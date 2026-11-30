// Kürsü v4 Pro — Yavuz Hoca Saha Defteri

const STORAGE_KEYS = {
  NOTES: 'kursu_v4_notes',
  CLASSES: 'kursu_v4_classes',
  SCHEDULE: 'kursu_v4_schedule',
  NOTIFIED: 'kursu_v4_notified'
};

const WEEK_DAYS = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma'];

let state = {
  notes: JSON.parse(localStorage.getItem(STORAGE_KEYS.NOTES) || '[]'),
  classes: JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]'),
  schedule: JSON.parse(localStorage.getItem(STORAGE_KEYS.SCHEDULE) || '{"0":[],"1":[],"2":[],"3":[],"4":[]}'),
  notifiedMap: JSON.parse(localStorage.getItem(STORAGE_KEYS.NOTIFIED) || '{}'),
  activeClass: 'ALL',
  detectedClass: '',
  editingNoteId: null,
  searchQuery: '',
  selectedDay: Math.min(Math.max(new Date().getDay() - 1, 0), 4),
  deferredInstallPrompt: null,
  timerSeconds: 300,
  timerInterval: null,
  timerRunning: false
};

// DOM References
const installStrip = document.getElementById('installStrip');
const installTriggerBtn = document.getElementById('installTriggerBtn');
const notifChip = document.getElementById('notifChip');
const micChip = document.getElementById('micChip');
const classScroller = document.getElementById('classScroller');
const noteCounter = document.getElementById('noteCounter');
const composerClassSelect = document.getElementById('composerClassSelect');
const smartDetectBanner = document.getElementById('smartDetectBanner');
const smartDetectLabel = document.getElementById('smartDetectLabel');
const noteInput = document.getElementById('noteInput');
const submitNoteBtn = document.getElementById('submitNoteBtn');
const voiceNoteBtn = document.getElementById('voiceNoteBtn');
const searchInput = document.getElementById('searchInput');
const notesFeed = document.getElementById('notesFeed');
const toastPill = document.getElementById('toastPill');

function saveState() {
  localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(state.notes));
  localStorage.setItem(STORAGE_KEYS.CLASSES, JSON.stringify(state.classes));
  localStorage.setItem(STORAGE_KEYS.SCHEDULE, JSON.stringify(state.schedule));
  localStorage.setItem(STORAGE_KEYS.NOTIFIED, JSON.stringify(state.notifiedMap));
}

function showToast(msg) {
  toastPill.textContent = msg;
  toastPill.classList.add('visible');
  clearTimeout(toastPill._t);
  toastPill._t = setTimeout(() => toastPill.classList.remove('visible'), 2200);
}

// Service Worker & PWA Install
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  state.deferredInstallPrompt = e;
  installStrip.style.display = 'block';
});

installTriggerBtn.addEventListener('click', async () => {
  if (!state.deferredInstallPrompt) return;
  state.deferredInstallPrompt.prompt();
  const choice = await state.deferredInstallPrompt.userChoice;
  if (choice.outcome === 'accepted') {
    installStrip.style.display = 'none';
    showToast('Ana ekrana eklendi');
  }
  state.deferredInstallPrompt = null;
});

window.addEventListener('appinstalled', () => {
  installStrip.style.display = 'none';
});

// Permissions
function updatePermissionIndicators() {
  if ('Notification' in window && Notification.permission === 'granted') {
    notifChip.classList.add('active');
    notifChip.querySelector('.label').textContent = 'Bildirim Açık';
  } else {
    notifChip.classList.remove('active');
    notifChip.querySelector('.label').textContent = 'Bildirim';
  }

  if (navigator.permissions && navigator.permissions.query) {
    navigator.permissions.query({ name: 'microphone' }).then(res => {
      if (res.state === 'granted') {
        micChip.classList.add('active');
        micChip.querySelector('.label').textContent = 'Mikrofon Açık';
      } else {
        micChip.classList.remove('active');
        micChip.querySelector('.label').textContent = 'Mikrofon';
      }
    }).catch(() => {});
  }
}

async function askNotificationPermission(silent = false) {
  if (!('Notification' in window)) return;
  if (Notification.permission === 'default') {
    const res = await Notification.requestPermission();
    updatePermissionIndicators();
    if (!silent) showToast(res === 'granted' ? 'Bildirim izni verildi' : 'Bildirim izni reddedildi');
  } else {
    updatePermissionIndicators();
    if (!silent && Notification.permission === 'granted') showToast('Bildirimler zaten aktif');
  }
}

async function askMicrophonePermission(silent = false) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach(t => t.stop());
    updatePermissionIndicators();
    if (!silent) showToast('Mikrofon izni verildi');
  } catch {
    updatePermissionIndicators();
    if (!silent) showToast('Mikrofon erişimi engellendi');
  }
}

notifChip.addEventListener('click', () => askNotificationPermission(false));
micChip.addEventListener('click', () => askMicrophonePermission(false));

// Navigation Tabs
document.querySelectorAll('.nav-tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.view;
    document.querySelectorAll('.nav-tab-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.querySelectorAll('.view-section').forEach(sec => sec.classList.remove('active'));
    document.getElementById(`view-${target}`).classList.add('active');

    const composerBar = document.getElementById('composerBar');
    composerBar.style.display = target === 'notes' ? 'flex' : 'none';
    if (target !== 'notes') smartDetectBanner.classList.remove('visible');
  });
});

// Class Normalization & Auto-Detection
function normalizeClass(raw) {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '');
  const match = cleaned.match(/^(\d{1,2})[-]?([A-ZÇĞİÖŞÜ])$/);
  if (match) return `${match[1]}-${match[2]}`;
  return raw.trim().toUpperCase();
}

function detectClassInText(text) {
  for (const cls of state.classes) {
    const compact = cls.replace('-', '');
    const rx1 = new RegExp(`(^|\s)${cls.replace('-', '[-\s]?')}(\s|$|[.,!?])`, 'i');
    const rx2 = new RegExp(`(^|\s)${compact}(\s|$|[.,!?])`, 'i');
    if (rx1.test(text) || rx2.test(text)) return cls;
  }
  const autoMatch = text.match(/(?:^|\s)(\d{1,2})\s*-?\s*([a-zA-ZçğıöşüÇĞİÖŞÜ])(?=\s|$|[.,!?])/);
  if (autoMatch) {
    return `${autoMatch[1]}-${autoMatch[2].toUpperCase()}`;
  }
  return '';
}

function refreshDetectedBanner() {
  const found = detectClassInText(noteInput.value);
  state.detectedClass = found;
  if (found && !composerClassSelect.value) {
    smartDetectLabel.textContent = `Otomatik Sınıf: ${found}`;
    smartDetectBanner.classList.add('visible');
  } else {
    smartDetectBanner.classList.remove('visible');
  }
}

document.getElementById('dismissDetectBtn').addEventListener('click', () => {
  state.detectedClass = '';
  smartDetectBanner.classList.remove('visible');
});

noteInput.addEventListener('input', () => {
  noteInput.style.height = 'auto';
  noteInput.style.height = Math.min(noteInput.scrollHeight, 88) + 'px';
  refreshDetectedBanner();
});

// Render Classes
function renderClasses() {
  let html = `<button class="pill-tab ${state.activeClass === 'ALL' ? 'active' : ''}" data-cls="ALL">Tümü</button>`;
  state.classes.forEach(cls => {
    html += `<button class="pill-tab ${state.activeClass === cls ? 'active' : ''}" data-cls="${escapeHtml(cls)}">${escapeHtml(cls)}</button>`;
  });
  html += `<button class="pill-tab pill-tab-add" id="openClassesSheetBtn">+ Sınıf</button>`;
  classScroller.innerHTML = html;

  classScroller.querySelectorAll('.pill-tab[data-cls]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.activeClass = btn.dataset.cls;
      composerClassSelect.value = state.activeClass !== 'ALL' ? state.activeClass : '';
      renderClasses();
      renderNotes();
    });
  });

  document.getElementById('openClassesSheetBtn').addEventListener('click', () => {
    renderManagedClasses();
    openSheet('classesSheet');
  });

  const prevVal = composerClassSelect.value;
  composerClassSelect.innerHTML = `<option value="">Oto</option>` +
    state.classes.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');

  if (state.classes.includes(prevVal)) {
    composerClassSelect.value = prevVal;
  } else if (state.activeClass !== 'ALL') {
    composerClassSelect.value = state.activeClass;
  }
}

function renderManagedClasses() {
  const container = document.getElementById('managedClassesList');
  if (state.classes.length === 0) {
    container.innerHTML = `<span style="font-size:0.78rem;color:var(--text-muted)">Henüz sınıf eklenmedi. Not yazarken "8a" yazarsanız otomatik oluşur.</span>`;
    return;
  }
  container.innerHTML = state.classes.map(c => `
    <span class="managed-chip">
      ${escapeHtml(c)}
      <button type="button" onclick="removeClass('${escapeHtml(c)}')">&times;</button>
    </span>
  `).join('');
}

window.removeClass = function(cls) {
  state.classes = state.classes.filter(c => c !== cls);
  if (state.activeClass === cls) state.activeClass = 'ALL';
  saveState();
  renderClasses();
  renderManagedClasses();
  renderNotes();
};

document.getElementById('addClassForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const inp = document.getElementById('newClassInput');
  const norm = normalizeClass(inp.value);
  if (!norm) return;
  if (!state.classes.includes(norm)) {
    state.classes.push(norm);
    saveState();
    renderClasses();
    renderManagedClasses();
    showToast(`${norm} eklendi`);
  }
  inp.value = '';
});

// Create Note
function createNote() {
  const raw = noteInput.value.trim();
  if (!raw) return;

  let tag = composerClassSelect.value || state.detectedClass || detectClassInText(raw) || '';
  if (tag) {
    tag = normalizeClass(tag);
    if (!state.classes.includes(tag)) {
      state.classes.push(tag);
      renderClasses();
    }
  }

  state.notes.unshift({
    id: Date.now().toString(),
    text: raw,
    classTag: tag,
    createdAt: new Date().toISOString(),
    updatedAt: null,
    pinned: false,
    done: false
  });

  saveState();
  noteInput.value = '';
  noteInput.style.height = 'auto';
  state.detectedClass = '';
  smartDetectBanner.classList.remove('visible');
  renderNotes();
}

submitNoteBtn.addEventListener('click', createNote);
noteInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    createNote();
  }
});

searchInput.addEventListener('input', (e) => {
  state.searchQuery = e.target.value.trim().toLowerCase();
  renderNotes();
});

function formatTimestamp(iso) {
  const d = new Date(iso);
  const now = new Date();
  const timeStr = d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return `Bugün ${timeStr}`;
  return `${d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })} • ${timeStr}`;
}

// Render Notes + Inline Pencil Edit
function renderNotes() {
  const filtered = state.notes
    .filter(n => {
      const matchClass = state.activeClass === 'ALL' || n.classTag === state.activeClass;
      const matchQuery = !state.searchQuery ||
        n.text.toLowerCase().includes(state.searchQuery) ||
        (n.classTag && n.classTag.toLowerCase().includes(state.searchQuery));
      return matchClass && matchQuery;
    })
    .sort((a, b) => (a.pinned === b.pinned ? Number(b.id) - Number(a.id) : a.pinned ? -1 : 1));

  noteCounter.textContent = `${filtered.length} kayıt`;

  if (filtered.length === 0) {
    notesFeed.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
            <polyline points="14 2 14 8 20 8"/>
          </svg>
        </div>
        <h3>${state.activeClass === 'ALL' ? 'Henüz not bulunmuyor' : state.activeClass + ' sınıfı için not yok'}</h3>
        <p>Alttaki alandan hızlıca yazın veya mikrofona dokunup sesli not bırakın.</p>
      </div>
    `;
    return;
  }

  notesFeed.innerHTML = filtered.map(n => {
    const isEditing = state.editingNoteId === n.id;

    return `
      <article class="note-card ${n.pinned ? 'pinned' : ''} ${n.done ? 'done' : ''} ${isEditing ? 'editing' : ''}">
        <div class="note-meta-row">
          <div class="note-badges">
            ${n.classTag ? `<span class="badge-class">${escapeHtml(n.classTag)}</span>` : ''}
            <span class="badge-time">${formatTimestamp(n.createdAt)}</span>
            ${n.updatedAt ? `<span class="badge-edited">düzenlendi</span>` : ''}
          </div>
          <div class="card-toolbar">
            <button class="tool-icon-btn ${isEditing ? 'is-edit-active' : ''}" onclick="startNoteEdit('${n.id}')" title="Düzenle">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M12 20h9"/>
                <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>
              </svg>
            </button>
            <button class="tool-icon-btn ${n.pinned ? 'is-pinned' : ''}" onclick="togglePin('${n.id}')" title="Sabitle">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="${n.pinned ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2">
                <path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>
              </svg>
            </button>
            <button class="tool-icon-btn ${n.done ? 'is-done' : ''}" onclick="toggleDone('${n.id}')" title="Tamamlandı">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3">
                <polyline points="20 6 9 17 4 12"/>
              </svg>
            </button>
            <button class="tool-icon-btn btn-delete" onclick="deleteNote('${n.id}')" title="Sil">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
              </svg>
            </button>
          </div>
        </div>

        ${isEditing ? `
          <div class="inline-edit-wrap">
            <textarea id="editArea-${n.id}" class="inline-edit-textarea" onkeydown="handleEditKeydown(event, '${n.id}')">${escapeHtml(n.text)}</textarea>
            <div class="inline-edit-controls">
              <input type="text" id="editClass-${n.id}" class="inline-class-input" value="${escapeHtml(n.classTag || '')}" placeholder="Sınıf (8A)" />
              <div class="inline-edit-btns">
                <button type="button" class="btn-edit-cancel" onclick="cancelNoteEdit()">Vazgeç</button>
                <button type="button" class="btn-edit-save" onclick="commitNoteEdit('${n.id}')">Kaydet</button>
              </div>
            </div>
          </div>
        ` : `
          <div class="note-text">${escapeHtml(n.text)}</div>
        `}
      </article>
    `;
  }).join('');

  if (state.editingNoteId) {
    const activeArea = document.getElementById(`editArea-${state.editingNoteId}`);
    if (activeArea) {
      activeArea.focus();
      activeArea.setSelectionRange(activeArea.value.length, activeArea.value.length);
    }
  }
}

window.startNoteEdit = function(id) {
  if (state.editingNoteId === id) {
    state.editingNoteId = null;
  } else {
    state.editingNoteId = id;
  }
  renderNotes();
};

window.cancelNoteEdit = function() {
  state.editingNoteId = null;
  renderNotes();
};

window.commitNoteEdit = function(id) {
  const area = document.getElementById(`editArea-${id}`);
  const clsInp = document.getElementById(`editClass-${id}`);
  if (!area) return;

  const updatedText = area.value.trim();
  if (!updatedText) {
    showToast('Not metni boş bırakılamaz');
    return;
  }

  const rawCls = clsInp ? clsInp.value.trim() : '';
  const updatedClass = rawCls ? normalizeClass(rawCls) : '';

  if (updatedClass && !state.classes.includes(updatedClass)) {
    state.classes.push(updatedClass);
    renderClasses();
  }

  const target = state.notes.find(x => x.id === id);
  if (target) {
    target.text = updatedText;
    target.classTag = updatedClass;
    target.updatedAt = new Date().toISOString();
  }

  state.editingNoteId = null;
  saveState();
  renderNotes();
  showToast('Not güncellendi');
};

window.handleEditKeydown = function(e, id) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    commitNoteEdit(id);
  } else if (e.key === 'Escape') {
    cancelNoteEdit();
  }
};

window.togglePin = function(id) {
  const item = state.notes.find(x => x.id === id);
  if (item) {
    item.pinned = !item.pinned;
    saveState();
    renderNotes();
  }
};

window.toggleDone = function(id) {
  const item = state.notes.find(x => x.id === id);
  if (item) {
    item.done = !item.done;
    saveState();
    renderNotes();
  }
};

window.deleteNote = function(id) {
  if (state.editingNoteId === id) state.editingNoteId = null;
  state.notes = state.notes.filter(x => x.id !== id);
  saveState();
  renderNotes();
  showToast('Not silindi');
};

// Voice Recognition
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let isRecording = false;

if (SpeechRec) {
  recognition = new SpeechRec();
  recognition.lang = 'tr-TR';
  recognition.continuous = false;
  recognition.interimResults = true;

  let baseText = '';
  recognition.onstart = () => {
    isRecording = true;
    baseText = noteInput.value ? noteInput.value + ' ' : '';
    voiceNoteBtn.classList.add('recording');
    showToast('Dinleniyor...');
  };

  recognition.onresult = (e) => {
    let transcript = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      transcript += e.results[i][0].transcript;
    }
    noteInput.value = baseText + transcript;
    noteInput.style.height = 'auto';
    noteInput.style.height = Math.min(noteInput.scrollHeight, 88) + 'px';
    refreshDetectedBanner();
  };

  recognition.onerror = () => {
    isRecording = false;
    voiceNoteBtn.classList.remove('recording');
  };

  recognition.onend = () => {
    isRecording = false;
    voiceNoteBtn.classList.remove('recording');
  };

  voiceNoteBtn.addEventListener('click', async () => {
    await askMicrophonePermission(true);
    if (isRecording) recognition.stop();
    else recognition.start();
  });
} else {
  voiceNoteBtn.addEventListener('click', () => showToast('Tarayıcı sesli girişi desteklemiyor'));
}

// Weekly Schedule
function renderSchedule() {
  document.getElementById('segmentedDays').innerHTML = WEEK_DAYS.map((day, idx) => `
    <button class="seg-day-btn ${state.selectedDay === idx ? 'active' : ''}" onclick="selectDay(${idx})">${day.slice(0, 3)}</button>
  `).join('');

  document.getElementById('dayTitle').textContent = `${WEEK_DAYS[state.selectedDay]} Programı`;
  const lessons = (state.schedule[state.selectedDay] || []).sort((a, b) => a.time.localeCompare(b.time));
  const listEl = document.getElementById('lessonsStack');

  if (lessons.length === 0) {
    listEl.innerHTML = `
      <div class="empty-state" style="padding:36px 16px;">
        <h3>Ders kaydı yok</h3>
        <p>"+ Ders Ekle" butonundan saat ve sınıf bilgisi girebilirsiniz.</p>
      </div>
    `;
    return;
  }

  listEl.innerHTML = lessons.map(l => `
    <div class="lesson-card">
      <div class="lesson-left">
        <span class="lesson-time-pill">${escapeHtml(l.time)}</span>
        <div>
          <div class="lesson-class-name">${escapeHtml(l.className)}</div>
          <div class="lesson-desc">${escapeHtml(l.detail || 'Ders')}</div>
        </div>
      </div>
      <button class="tool-icon-btn btn-delete" onclick="deleteLesson('${l.id}')" title="Sil">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
        </svg>
      </button>
    </div>
  `).join('');
}

window.selectDay = function(idx) {
  state.selectedDay = idx;
  renderSchedule();
};

document.getElementById('openLessonSheetBtn').addEventListener('click', () => {
  askNotificationPermission(true);
  openSheet('lessonSheet');
});

document.getElementById('addLessonForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const time = document.getElementById('lessonTimeInput').value;
  const cls = normalizeClass(document.getElementById('lessonClassInput').value);
  const detail = document.getElementById('lessonDetailInput').value.trim();
  if (!time || !cls) return;

  if (!state.schedule[state.selectedDay]) state.schedule[state.selectedDay] = [];
  state.schedule[state.selectedDay].push({
    id: Date.now().toString(),
    time,
    className: cls,
    detail
  });

  if (!state.classes.includes(cls)) {
    state.classes.push(cls);
    renderClasses();
  }

  saveState();
  renderSchedule();
  closeSheets();
  e.target.reset();
  showToast(`${time} — ${cls} eklendi`);
});

window.deleteLesson = function(id) {
  state.schedule[state.selectedDay] = state.schedule[state.selectedDay].filter(x => x.id !== id);
  saveState();
  renderSchedule();
};

// Local Lesson Notifications
function checkUpcomingLessons() {
  const now = new Date();
  const dayIdx = now.getDay() - 1;
  if (dayIdx < 0 || dayIdx > 4) return;

  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const nowHM = `${hh}:${mm}`;
  const dateKey = now.toISOString().slice(0, 10);

  const lessons = state.schedule[dayIdx] || [];
  lessons.forEach(lesson => {
    const key = `${dateKey}_${lesson.id}_${lesson.time}`;
    if (lesson.time === nowHM && !state.notifiedMap[key]) {
      state.notifiedMap[key] = true;
      saveState();
      showToast(`Ders Vakti: ${lesson.time} — ${lesson.className}`);
      if (navigator.vibrate) navigator.vibrate([200, 100, 200]);

      if ('Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification(`Ders Vakti: ${lesson.className}`, {
            body: `${lesson.time} — ${lesson.detail || 'Sınıfınıza geçiş saati'}`,
            icon: './icon.svg',
            tag: key
          });
        } catch {}
      }
    }
  });
}

// Classroom Timer
const timerDisplay = document.getElementById('timerDisplay');
const timerToggleBtn = document.getElementById('timerToggleBtn');
const timerResetBtn = document.getElementById('timerResetBtn');

function updateTimerDisplay() {
  const m = Math.floor(state.timerSeconds / 60);
  const s = state.timerSeconds % 60;
  timerDisplay.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

document.querySelectorAll('.preset-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    clearInterval(state.timerInterval);
    state.timerRunning = false;
    timerToggleBtn.textContent = 'Başlat';
    state.timerSeconds = Number(btn.dataset.sec);
    updateTimerDisplay();
  });
});

timerToggleBtn.addEventListener('click', () => {
  if (state.timerRunning) {
    clearInterval(state.timerInterval);
    state.timerRunning = false;
    timerToggleBtn.textContent = 'Devam Et';
  } else {
    if (state.timerSeconds <= 0) state.timerSeconds = 300;
    state.timerRunning = true;
    timerToggleBtn.textContent = 'Duraklat';
    state.timerInterval = setInterval(() => {
      state.timerSeconds--;
      updateTimerDisplay();
      if (state.timerSeconds <= 0) {
        clearInterval(state.timerInterval);
        state.timerRunning = false;
        timerToggleBtn.textContent = 'Başlat';
        if (navigator.vibrate) navigator.vibrate([300, 120, 300]);
        showToast('Süre doldu');
      }
    }, 1000);
  }
});

timerResetBtn.addEventListener('click', () => {
  clearInterval(state.timerInterval);
  state.timerRunning = false;
  state.timerSeconds = 300;
  timerToggleBtn.textContent = 'Başlat';
  updateTimerDisplay();
});

document.getElementById('manualSaveBtn').addEventListener('click', () => {
  saveState();
  showToast(`Cihaza kaydedildi (${state.notes.length} not)`);
});

// Sheet Modal Helpers
function openSheet(id) {
  document.getElementById(id).classList.add('open');
}
function closeSheets() {
  document.querySelectorAll('.sheet-backdrop').forEach(el => el.classList.remove('open'));
}
document.querySelectorAll('.sheet-backdrop').forEach(el => {
  el.addEventListener('click', (e) => { if (e.target === el) closeSheets(); });
});
document.querySelectorAll('.close-sheet').forEach(btn => btn.addEventListener('click', closeSheets));

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Init
updatePermissionIndicators();
renderClasses();
renderNotes();
renderSchedule();
updateTimerDisplay();
checkUpcomingLessons();
setInterval(checkUpcomingLessons, 15000);
