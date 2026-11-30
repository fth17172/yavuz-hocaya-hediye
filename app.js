// Kürsü — Yavuz Hoca Saha Asistanı (Pure Vanilla JS, Offline-First PWA)

const STORAGE_KEYS = {
  NOTES: 'kursu_notes_v1',
  CLASSES: 'kursu_classes_v1',
  SCHEDULE: 'kursu_schedule_v1'
};

const DAYS = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma'];

let state = {
  notes: JSON.parse(localStorage.getItem(STORAGE_KEYS.NOTES) || '[]'),
  classes: JSON.parse(localStorage.getItem(STORAGE_KEYS.CLASSES) || '[]'),
  schedule: JSON.parse(localStorage.getItem(STORAGE_KEYS.SCHEDULE) || '{"0":[],"1":[],"2":[],"3":[],"4":[]}'),
  activeClassFilter: 'ALL',
  searchQuery: '',
  activeTab: 'notes',
  selectedDay: Math.min(Math.max(new Date().getDay() - 1, 0), 4),
  deferredInstallPrompt: null,
  timerSeconds: 300,
  timerInterval: null,
  timerRunning: false
};

// DOM Elements
const notesListEl = document.getElementById('notesList');
const classScrollerEl = document.getElementById('classScroller');
const composerClassSelect = document.getElementById('composerClassSelect');
const noteInput = document.getElementById('noteInput');
const sendBtn = document.getElementById('sendBtn');
const micBtn = document.getElementById('micBtn');
const searchInput = document.getElementById('searchInput');
const installBtn = document.getElementById('installBtn');
const toastEl = document.getElementById('toast');

// Save Helpers
function saveData() {
  localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(state.notes));
  localStorage.setItem(STORAGE_KEYS.CLASSES, JSON.stringify(state.classes));
  localStorage.setItem(STORAGE_KEYS.SCHEDULE, JSON.stringify(state.schedule));
}

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  setTimeout(() => toastEl.classList.remove('show'), 2400);
}

// PWA Service Worker & Install Handling
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  state.deferredInstallPrompt = e;
  installBtn.style.display = 'inline-flex';
});

installBtn.addEventListener('click', async () => {
  if (state.deferredInstallPrompt) {
    state.deferredInstallPrompt.prompt();
    const { outcome } = await state.deferredInstallPrompt.userChoice;
    if (outcome === 'accepted') {
      showToast('Kürsü ana ekrana eklendi');
    }
    state.deferredInstallPrompt = null;
  } else {
    openModal('installHelpModal');
  }
});

// Navigation Tabs
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.tab;
    state.activeTab = target;
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.querySelectorAll('.view-section').forEach(sec => sec.classList.remove('active'));
    document.getElementById(`view-${target}`).classList.add('active');

    // Show composer only on notes view
    document.getElementById('composerRow').style.display = target === 'notes' ? 'flex' : 'none';
  });
});

// Class Management (No pre-made dummy classes; teacher adds their own)
function renderClasses() {
  // Top filter bar
  let chipsHTML = `
    <button class="class-chip ${state.activeClassFilter === 'ALL' ? 'active' : ''}" data-class="ALL">
      Tümü
    </button>
  `;

  state.classes.forEach(cls => {
    chipsHTML += `
      <button class="class-chip ${state.activeClassFilter === cls ? 'active' : ''}" data-class="${escapeHtml(cls)}">
        ${escapeHtml(cls)}
      </button>
    `;
  });

  chipsHTML += `
    <button class="class-chip class-chip-add" id="openAddClassBtn">
      + Sınıf Ekle
    </button>
  `;

  classScrollerEl.innerHTML = chipsHTML;

  // Bind filter clicks
  classScrollerEl.querySelectorAll('.class-chip[data-class]').forEach(chip => {
    chip.addEventListener('click', () => {
      state.activeClassFilter = chip.dataset.class;
      if (state.activeClassFilter !== 'ALL') {
        composerClassSelect.value = state.activeClassFilter;
      } else {
        composerClassSelect.value = '';
      }
      renderClasses();
      renderNotes();
    });
  });

  document.getElementById('openAddClassBtn').addEventListener('click', () => {
    renderSavedClassesModal();
    openModal('classModal');
  });

  // Update composer dropdown
  const currentVal = composerClassSelect.value;
  composerClassSelect.innerHTML = `<option value="">Genel</option>` +
    state.classes.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  if (state.classes.includes(currentVal)) {
    composerClassSelect.value = currentVal;
  } else if (state.activeClassFilter !== 'ALL') {
    composerClassSelect.value = state.activeClassFilter;
  }
}

function renderSavedClassesModal() {
  const container = document.getElementById('savedClassesList');
  if (state.classes.length === 0) {
    container.innerHTML = '<span style="font-size:0.8rem;color:var(--text-muted)">Henüz sınıf eklenmedi.</span>';
    return;
  }
  container.innerHTML = state.classes.map(cls => `
    <span class="saved-class-pill">
      ${escapeHtml(cls)}
      <button type="button" onclick="removeClass('${escapeHtml(cls)}')">&times;</button>
    </span>
  `).join('');
}

window.removeClass = function(cls) {
  state.classes = state.classes.filter(c => c !== cls);
  if (state.activeClassFilter === cls) state.activeClassFilter = 'ALL';
  saveData();
  renderClasses();
  renderSavedClassesModal();
  renderNotes();
};

document.getElementById('addClassForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = document.getElementById('newClassName');
  const val = input.value.trim().toUpperCase();
  if (!val) return;
  if (!state.classes.includes(val)) {
    state.classes.push(val);
    saveData();
    renderClasses();
    renderSavedClassesModal();
    showToast(`${val} eklendi`);
  }
  input.value = '';
});

// Notes Logic (No gimmicky auto-tags, clean & direct)
function detectClassInText(text) {
  for (const cls of state.classes) {
    const escaped = cls.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
    const regex = new RegExp(`(^|\\s)${escaped}(\\s|$|[.,!?])`, 'i');
    if (regex.test(text)) return cls;
  }
  return null;
}

function addNote() {
  const raw = noteInput.value.trim();
  if (!raw) return;

  let chosenClass = composerClassSelect.value;
  if (!chosenClass) {
    const matched = detectClassInText(raw);
    if (matched) chosenClass = matched;
  }

  const newNote = {
    id: Date.now().toString(),
    text: raw,
    className: chosenClass || '',
    createdAt: new Date().toISOString(),
    pinned: false,
    completed: false
  };

  state.notes.unshift(newNote);
  saveData();
  noteInput.value = '';
  noteInput.style.height = 'auto';
  renderNotes();
}

sendBtn.addEventListener('click', addNote);
noteInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    addNote();
  }
});

noteInput.addEventListener('input', () => {
  noteInput.style.height = 'auto';
  noteInput.style.height = Math.min(noteInput.scrollHeight, 88) + 'px';
});

searchInput.addEventListener('input', (e) => {
  state.searchQuery = e.target.value.trim().toLowerCase();
  renderNotes();
});

function formatTime(iso) {
  const d = new Date(iso);
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  const timeStr = d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  if (isToday) return `Bugün ${timeStr}`;
  return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' }) + ` • ${timeStr}`;
}

function renderNotes() {
  let filtered = state.notes.filter(n => {
    const matchesClass = state.activeClassFilter === 'ALL' || n.className === state.activeClassFilter;
    const matchesQuery = !state.searchQuery ||
      n.text.toLowerCase().includes(state.searchQuery) ||
      (n.className && n.className.toLowerCase().includes(state.searchQuery));
    return matchesClass && matchesQuery;
  });

  // Sort: Pinned first, then newest
  filtered.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return Number(b.id) - Number(a.id);
  });

  if (filtered.length === 0) {
    notesListEl.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>
          </svg>
        </div>
        <h3>${state.activeClassFilter === 'ALL' ? 'Saha defteri hazır' : state.activeClassFilter + ' için kayıt yok'}</h3>
        <p>Aşağıdan sesli veya yazılı olarak anında not bırakabilirsiniz.</p>
      </div>
    `;
    return;
  }

  notesListEl.innerHTML = filtered.map(note => `
    <article class="note-card ${note.pinned ? 'pinned' : ''} ${note.completed ? 'completed' : ''}">
      <div class="note-meta">
        <div class="note-meta-left">
          ${note.className ? `<span class="note-class-tag">${escapeHtml(note.className)}</span>` : ''}
          <span class="note-time">${formatTime(note.createdAt)}</span>
        </div>
        <div class="note-actions">
          <button class="card-btn ${note.pinned ? 'pin-active' : ''}" title="Sabitle" onclick="togglePin('${note.id}')">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="${note.pinned ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2">
              <path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>
            </svg>
          </button>
          <button class="card-btn ${note.completed ? 'check-active' : ''}" title="Tamamlandı" onclick="toggleComplete('${note.id}')">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
              <polyline points="20 6 9 17 4 12"/>
            </svg>
          </button>
          <button class="card-btn" title="Sil" onclick="deleteNote('${note.id}')">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
            </svg>
          </button>
        </div>
      </div>
      <div class="note-text">${escapeHtml(note.text)}</div>
    </article>
  `).join('');
}

window.togglePin = function(id) {
  const note = state.notes.find(n => n.id === id);
  if (note) {
    note.pinned = !note.pinned;
    saveData();
    renderNotes();
  }
};

window.toggleComplete = function(id) {
  const note = state.notes.find(n => n.id === id);
  if (note) {
    note.completed = !note.completed;
    saveData();
    renderNotes();
  }
};

window.deleteNote = function(id) {
  state.notes = state.notes.filter(n => n.id !== id);
  saveData();
  renderNotes();
  showToast('Kayıt silindi');
};

// Voice Recognition (Turkish Web Speech API)
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let isRecording = false;

if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.lang = 'tr-TR';
  recognition.continuous = false;
  recognition.interimResults = true;

  let baseText = '';

  recognition.onstart = () => {
    isRecording = true;
    baseText = noteInput.value ? noteInput.value + ' ' : '';
    micBtn.classList.add('recording');
    showToast('Dinleniyor...');
  };

  recognition.onresult = (event) => {
    let transcript = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      transcript += event.results[i][0].transcript;
    }
    noteInput.value = baseText + transcript;
    noteInput.style.height = 'auto';
    noteInput.style.height = Math.min(noteInput.scrollHeight, 88) + 'px';
  };

  recognition.onerror = () => {
    isRecording = false;
    micBtn.classList.remove('recording');
    showToast('Ses algılanamadı');
  };

  recognition.onend = () => {
    isRecording = false;
    micBtn.classList.remove('recording');
  };

  micBtn.addEventListener('click', () => {
    if (isRecording) {
      recognition.stop();
    } else {
      recognition.start();
    }
  });
} else {
  micBtn.addEventListener('click', () => {
    showToast('Bu tarayıcı sesli girişi desteklemiyor');
  });
}

// Schedule Management
function renderSchedule() {
  const dayTabsEl = document.getElementById('dayTabs');
  dayTabsEl.innerHTML = DAYS.map((day, idx) => `
    <button class="day-tab ${state.selectedDay === idx ? 'active' : ''}" onclick="selectDay(${idx})">
      ${day.slice(0, 3)}
    </button>
  `).join('');

  document.getElementById('selectedDayTitle').textContent = `${DAYS[state.selectedDay]} Programı`;

  const lessons = (state.schedule[state.selectedDay] || []).sort((a, b) => a.time.localeCompare(b.time));
  const listEl = document.getElementById('scheduleList');

  if (lessons.length === 0) {
    listEl.innerHTML = `
      <div class="empty-state" style="padding:32px 16px;">
        <h3>${DAYS[state.selectedDay]} için ders eklenmemiş</h3>
        <p>"+ Ders Ekle" butonuyla saat ve sınıf ekleyebilirsiniz.</p>
      </div>
    `;
  } else {
    listEl.innerHTML = lessons.map(item => `
      <div class="lesson-card">
        <div class="lesson-left">
          <div class="lesson-time">${escapeHtml(item.time)}</div>
          <div class="lesson-details">
            <h4>${escapeHtml(item.className)}</h4>
            <span>${escapeHtml(item.note || 'İngilizce Dersi')}</span>
          </div>
        </div>
        <button class="card-btn" onclick="deleteLesson('${item.id}')" title="Sil">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
          </svg>
        </button>
      </div>
    `).join('');
  }

  updateNextClassBanner();
}

window.selectDay = function(idx) {
  state.selectedDay = idx;
  renderSchedule();
};

document.getElementById('openAddLessonBtn').addEventListener('click', () => {
  openModal('lessonModal');
});

document.getElementById('addLessonForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const time = document.getElementById('lessonTime').value;
  const className = document.getElementById('lessonClass').value.trim().toUpperCase();
  const note = document.getElementById('lessonNote').value.trim();

  if (!time || !className) return;

  if (!state.schedule[state.selectedDay]) state.schedule[state.selectedDay] = [];
  state.schedule[state.selectedDay].push({
    id: Date.now().toString(),
    time,
    className,
    note
  });

  // Also offer class in quick filter automatically if not present
  if (!state.classes.includes(className)) {
    state.classes.push(className);
    renderClasses();
  }

  saveData();
  renderSchedule();
  closeModals();
  e.target.reset();
  showToast('Ders programa eklendi');
});

window.deleteLesson = function(id) {
  state.schedule[state.selectedDay] = state.schedule[state.selectedDay].filter(l => l.id !== id);
  saveData();
  renderSchedule();
  showToast('Ders kaldırıldı');
};

function updateNextClassBanner() {
  const banner = document.getElementById('nextClassBanner');
  const textEl = document.getElementById('nextClassText');
  const todayIdx = new Date().getDay() - 1;

  if (todayIdx < 0 || todayIdx > 4) {
    banner.style.display = 'none';
    return;
  }

  const lessons = (state.schedule[todayIdx] || []).sort((a, b) => a.time.localeCompare(b.time));
  if (lessons.length === 0) {
    banner.style.display = 'none';
    return;
  }

  const now = new Date();
  const nowStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const next = lessons.find(l => l.time >= nowStr);

  banner.style.display = 'flex';
  if (next) {
    textEl.innerHTML = `Sıradaki Ders: <span class="next-class-badge">${escapeHtml(next.time)} — ${escapeHtml(next.className)}</span>`;
  } else {
    textEl.innerHTML = `Bugünkü ders programı tamamlandı`;
  }
}

// Class Activity Timer (Practical, non-gimmicky)
const timerDisplay = document.getElementById('timerDisplay');
const timerStartBtn = document.getElementById('timerStartBtn');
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
    timerStartBtn.textContent = 'Başlat';
    state.timerSeconds = parseInt(btn.dataset.sec, 10);
    updateTimerDisplay();
  });
});

timerStartBtn.addEventListener('click', () => {
  if (state.timerRunning) {
    clearInterval(state.timerInterval);
    state.timerRunning = false;
    timerStartBtn.textContent = 'Devam Et';
  } else {
    if (state.timerSeconds <= 0) state.timerSeconds = 300;
    state.timerRunning = true;
    timerStartBtn.textContent = 'Duraklat';
    state.timerInterval = setInterval(() => {
      state.timerSeconds--;
      updateTimerDisplay();
      if (state.timerSeconds <= 0) {
        clearInterval(state.timerInterval);
        state.timerRunning = false;
        timerStartBtn.textContent = 'Başlat';
        if (navigator.vibrate) navigator.vibrate([250, 100, 250]);
        showToast('Süre doldu');
      }
    }, 1000);
  }
});

timerResetBtn.addEventListener('click', () => {
  clearInterval(state.timerInterval);
  state.timerRunning = false;
  state.timerSeconds = 300;
  timerStartBtn.textContent = 'Başlat';
  updateTimerDisplay();
});

// Backup / Export JSON
document.getElementById('exportBackupBtn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify({
    notes: state.notes,
    classes: state.classes,
    schedule: state.schedule
  }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `kursu-yedek-${new Date().toISOString().slice(0,10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Yedek dosyası indirildi');
});

// Modals
function openModal(id) {
  document.getElementById(id).classList.add('open');
}

function closeModals() {
  document.querySelectorAll('.modal-backdrop').forEach(m => m.classList.remove('open'));
}

document.querySelectorAll('.modal-backdrop').forEach(backdrop => {
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModals();
  });
});

document.querySelectorAll('.close-modal-btn').forEach(btn => {
  btn.addEventListener('click', closeModals);
});

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Init
renderClasses();
renderNotes();
renderSchedule();
updateTimerDisplay();
setInterval(updateNextClassBanner, 60000);
