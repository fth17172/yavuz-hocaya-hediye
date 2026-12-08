// Kürsü v8 Neon — Yavuz Hoca Saha Defteri

document.addEventListener('DOMContentLoaded', () => {
  const STORAGE_KEYS = {
    NOTES: 'kursu_v8_notes',
    CLASSES: 'kursu_v8_classes',
    SCHEDULE: 'kursu_v8_schedule',
    NOTIFIED: 'kursu_v8_notified',
    INIT_DONE: 'kursu_v8_initialized'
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

  // First-time launch: ONLY 8-İ as sample class, free to delete or add anything
  if (!localStorage.getItem(STORAGE_KEYS.INIT_DONE) && state.notes.length === 0) {
    state.classes = ['8-İ'];
    state.notes = [
      {
        id: String(Date.now() - 1000),
        text: 'Yavuz Hocam, Öğretmenler Gününüz Kutlu Olsun! Tepedeki sınıfları yanındaki × tuşuyla silebilir veya "+ Sınıf" ile istediğiniz ismi ekleyebilirsiniz.',
        classTag: '8-İ',
        createdAt: new Date().toISOString(),
        updatedAt: null,
        pinned: true,
        done: false
      }
    ];
    localStorage.setItem(STORAGE_KEYS.INIT_DONE, '1');
    saveState();
  }

  // DOM References
  const headerInstallBtn = document.getElementById('headerInstallBtn');
  const notifChip = document.getElementById('notifChip');
  const micChip = document.getElementById('micChip');
  const heroBriefTitle = document.getElementById('heroBriefTitle');
  const heroBriefKicker = document.getElementById('heroBriefKicker');
  const heroQuickBtn = document.getElementById('heroQuickBtn');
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
  const segmentedDays = document.getElementById('segmentedDays');
  const lessonsStack = document.getElementById('lessonsStack');
  const managedClassesList = document.getElementById('managedClassesList');

  function saveState() {
    localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(state.notes));
    localStorage.setItem(STORAGE_KEYS.CLASSES, JSON.stringify(state.classes));
    localStorage.setItem(STORAGE_KEYS.SCHEDULE, JSON.stringify(state.schedule));
    localStorage.setItem(STORAGE_KEYS.NOTIFIED, JSON.stringify(state.notifiedMap));
  }

  function showToast(msg) {
    if (!toastPill) return;
    toastPill.textContent = msg;
    toastPill.classList.add('visible');
    clearTimeout(toastPill._t);
    toastPill._t = setTimeout(() => toastPill.classList.remove('visible'), 2400);
  }

  // Service Worker Registration
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  function isRunningStandalone() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  }

  if (isRunningStandalone() && headerInstallBtn) {
    headerInstallBtn.classList.add('hidden-standalone');
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    if (headerInstallBtn) headerInstallBtn.classList.remove('hidden-standalone');
  });

  if (headerInstallBtn) {
    headerInstallBtn.addEventListener('click', async () => {
      if (state.deferredInstallPrompt) {
        state.deferredInstallPrompt.prompt();
        const choice = await state.deferredInstallPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          headerInstallBtn.classList.add('hidden-standalone');
          showToast('Kürsü ana ekrana kuruldu!');
        }
        state.deferredInstallPrompt = null;
      } else {
        openSheet('installGuideSheet');
      }
    });
  }

  window.addEventListener('appinstalled', () => {
    if (headerInstallBtn) headerInstallBtn.classList.add('hidden-standalone');
  });

  // Permissions
  function updatePermissionIndicators() {
    if ('Notification' in window && Notification.permission === 'granted') {
      notifChip.classList.add('active');
    } else {
      notifChip.classList.remove('active');
    }

    if (navigator.permissions && navigator.permissions.query) {
      navigator.permissions.query({ name: 'microphone' }).then(res => {
        if (res.state === 'granted') micChip.classList.add('active');
        else micChip.classList.remove('active');
      }).catch(() => {});
    }
  }

  async function askNotificationPermission(silent = false) {
    if (!('Notification' in window)) {
      if (!silent) showToast('Tarayıcı bildirim desteklemiyor');
      return;
    }
    if (Notification.permission === 'default') {
      const res = await Notification.requestPermission();
      updatePermissionIndicators();
      if (!silent) showToast(res === 'granted' ? 'Ders bildirimleri açıldı' : 'Bildirim izni verilmedi');
    } else {
      updatePermissionIndicators();
      if (!silent) {
        showToast(Notification.permission === 'granted' ? 'Bildirimler zaten açık' : 'Tarayıcı ayarlarından bildirim açın');
      }
    }
  }

  async function askMicrophonePermission(silent = false) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(t => t.stop());
      updatePermissionIndicators();
      if (!silent) showToast('Mikrofon erişimi açık');
    } catch {
      updatePermissionIndicators();
      if (!silent) showToast('Mikrofon izni verilmedi');
    }
  }

  notifChip.addEventListener('click', () => askNotificationPermission(false));
  micChip.addEventListener('click', () => askMicrophonePermission(false));

  // Bottom Navigation Tabs
  function switchView(target) {
    document.querySelectorAll('.nav-tab-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.view === target);
    });
    document.querySelectorAll('.view-section').forEach(sec => {
      sec.classList.toggle('active', sec.id === `view-${target}`);
    });
    const composerBar = document.getElementById('composerBar');
    if (composerBar) composerBar.style.display = target === 'notes' ? 'flex' : 'none';
    if (target !== 'notes') smartDetectBanner.classList.remove('visible');
  }

  document.querySelectorAll('.nav-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  // Hero Next-Lesson / Summary Card
  function updateHeroBrief() {
    const now = new Date();
    const dayIdx = now.getDay() - 1;
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const nowHM = `${hh}:${mm}`;

    if (dayIdx >= 0 && dayIdx <= 4) {
      const todayLessons = (state.schedule[dayIdx] || []).slice().sort((a, b) => a.time.localeCompare(b.time));
      const upcoming = todayLessons.find(l => l.time >= nowHM);
      if (upcoming) {
        heroBriefKicker.textContent = `${WEEK_DAYS[dayIdx]} • Sıradaki Ders`;
        heroBriefTitle.textContent = `${upcoming.time} — ${upcoming.className}${upcoming.detail ? ' (' + upcoming.detail + ')' : ''}`;
        heroQuickBtn.textContent = `${upcoming.className} Notu`;
        heroQuickBtn.onclick = () => {
          switchView('notes');
          composerClassSelect.value = upcoming.className;
          noteInput.focus();
        };
        return;
      }
    }

    heroBriefKicker.textContent = 'Hızlı Saha Defteri';
    heroBriefTitle.textContent = `${state.notes.length} not kayıtlı • ${state.classes.length} sınıf tanımlı`;
    heroQuickBtn.textContent = 'Program';
    heroQuickBtn.onclick = () => switchView('schedule');
  }

  // Flexible Class Normalization (Preserves Turkish 'İ' properly & allows custom names like "Kurs", "8-İ", "Etüt")
  function normalizeClass(raw) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return '';
    const upperTr = trimmed.toLocaleUpperCase('tr-TR');
    const compact = upperTr.replace(/\s+/g, '');
    const match = compact.match(/^(\d{1,2})[-]?([A-ZÇĞİÖŞÜ])$/);
    if (match) return `${match[1]}-${match[2]}`;
    return upperTr;
  }

  function escapeRegExp(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function detectClassInText(text) {
    for (const cls of state.classes) {
      const compact = cls.replace('-', '');
      const parts = cls.split('-');
      const flexPattern = parts.length === 2
        ? `${escapeRegExp(parts[0])}[-\\s]?${escapeRegExp(parts[1])}`
        : escapeRegExp(cls);
      const rx1 = new RegExp(`(?:^|\\s)${flexPattern}(?=\\s|$|[.,!?])`, 'i');
      const rx2 = new RegExp(`(?:^|\\s)${escapeRegExp(compact)}(?=\\s|$|[.,!?])`, 'i');
      if (rx1.test(text) || rx2.test(text)) return cls;
    }
    const autoMatch = text.match(/(?:^|\s)(\d{1,2})\s*-?\s*([a-zA-ZçğıöşüÇĞİÖŞÜ])(?=\s|$|[.,!?])/);
    if (autoMatch) {
      return `${autoMatch[1]}-${autoMatch[2].toLocaleUpperCase('tr-TR')}`;
    }
    return '';
  }

  function refreshDetectedBanner() {
    const found = detectClassInText(noteInput.value);
    state.detectedClass = found;
    if (found && !composerClassSelect.value) {
      smartDetectLabel.textContent = `Otomatik Sınıf Etiketi: ${found}`;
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

  // Delete Class Helper (Works both from top bar '×' and modal)
  function deleteClassItem(cls) {
    state.classes = state.classes.filter(c => c !== cls);
    if (state.activeClass === cls) state.activeClass = 'ALL';
    saveState();
    renderClasses();
    renderManagedClasses();
    renderNotes();
    updateHeroBrief();
    showToast(`${cls} sınıfı silindi`);
  }

  // Render Top Classes Bar with Direct Delete '×' Button on Every Class Pill
  function renderClasses() {
    let html = `<button type="button" class="pill-tab ${state.activeClass === 'ALL' ? 'active' : ''}" data-action="filter-class" data-cls="ALL">Tümü</button>`;
    state.classes.forEach(cls => {
      html += `
        <div class="pill-tab-group ${state.activeClass === cls ? 'active' : ''}">
          <button type="button" class="pill-tab-label" data-action="filter-class" data-cls="${escapeHtml(cls)}">${escapeHtml(cls)}</button>
          <button type="button" class="pill-tab-del" data-action="remove-class" data-cls="${escapeHtml(cls)}" title="${escapeHtml(cls)} Sınıfını Sil">&times;</button>
        </div>
      `;
    });
    html += `<button type="button" class="pill-tab pill-tab-add" data-action="open-classes">+ Sınıf Ekle</button>`;
    classScroller.innerHTML = html;

    const prevVal = composerClassSelect.value;
    composerClassSelect.innerHTML = `<option value="">Oto</option>` +
      state.classes.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');

    if (state.classes.includes(prevVal)) {
      composerClassSelect.value = prevVal;
    } else if (state.activeClass !== 'ALL') {
      composerClassSelect.value = state.activeClass;
    }
  }

  classScroller.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === 'filter-class') {
      state.activeClass = btn.dataset.cls;
      composerClassSelect.value = state.activeClass !== 'ALL' ? state.activeClass : '';
      renderClasses();
      renderNotes();
    } else if (action === 'remove-class') {
      e.stopPropagation();
      deleteClassItem(btn.dataset.cls);
    } else if (action === 'open-classes') {
      renderManagedClasses();
      openSheet('classesSheet');
      setTimeout(() => {
        const inp = document.getElementById('newClassInput');
        if (inp) inp.focus();
      }, 150);
    }
  });

  function renderManagedClasses() {
    if (state.classes.length === 0) {
      managedClassesList.innerHTML = `<span style="font-size:0.8rem;color:var(--text-muted)">Henüz sınıf eklenmedi. Yukarıdan istediğiniz sınıfı ekleyebilirsiniz.</span>`;
      return;
    }
    managedClassesList.innerHTML = state.classes.map(c => `
      <span class="managed-chip">
        ${escapeHtml(c)}
        <button type="button" data-action="remove-class" data-cls="${escapeHtml(c)}" title="Sil">&times;</button>
      </span>
    `).join('');
  }

  managedClassesList.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action="remove-class"]');
    if (!btn) return;
    deleteClassItem(btn.dataset.cls);
  });

  document.getElementById('addClassForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const inp = document.getElementById('newClassInput');
    const norm = normalizeClass(inp.value);
    if (!norm) return;
    if (!state.classes.includes(norm)) {
      state.classes.push(norm);
      state.activeClass = norm;
      saveState();
      renderClasses();
      renderManagedClasses();
      renderNotes();
      updateHeroBrief();
      showToast(`${norm} sınıfı eklendi`);
    } else {
      showToast(`${norm} zaten mevcut`);
    }
    inp.value = '';
  });

  // Create Note
  function createNote() {
    const raw = noteInput.value.trim();
    if (!raw) {
      showToast('Önce bir not yazın');
      noteInput.focus();
      return;
    }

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
    updateHeroBrief();
    showToast(tag ? `${tag} notu kaydedildi` : 'Not kaydedildi');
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

  // Render Notes with Staggered Animation Index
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
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M12 20h9"/>
              <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>
            </svg>
          </div>
          <h3>${state.activeClass === 'ALL' ? 'Not defteri hazır' : state.activeClass + ' için not yok'}</h3>
          <p>Alttan yazın veya mikrofona dokunun. "8i" yazdığınızda sınıf etiketi otomatik eklenir.</p>
        </div>
      `;
      return;
    }

    notesFeed.innerHTML = filtered.map((n, idx) => {
      const isEditing = state.editingNoteId === n.id;

      return `
        <article class="note-card ${n.classTag ? 'has-class' : ''} ${n.pinned ? 'pinned' : ''} ${n.done ? 'done' : ''} ${isEditing ? 'editing' : ''}" style="--i:${idx}" data-id="${n.id}">
          <div class="note-meta-row">
            <div class="note-badges">
              ${n.classTag ? `<span class="badge-class">${escapeHtml(n.classTag)}</span>` : ''}
              <span class="badge-time">${formatTimestamp(n.createdAt)}</span>
              ${n.updatedAt ? `<span class="badge-edited">düzenlendi</span>` : ''}
            </div>
            <div class="card-toolbar">
              <button type="button" class="tool-icon-btn ${isEditing ? 'is-edit-active' : ''}" data-action="edit" data-id="${n.id}" title="Düzenle">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M12 20h9"/>
                  <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>
                </svg>
              </button>
              <button type="button" class="tool-icon-btn ${n.pinned ? 'is-pinned' : ''}" data-action="pin" data-id="${n.id}" title="Sabitle">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="${n.pinned ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2">
                  <path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>
                </svg>
              </button>
              <button type="button" class="tool-icon-btn ${n.done ? 'is-done' : ''}" data-action="done" data-id="${n.id}" title="Tamamlandı">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4">
                  <polyline points="20 6 9 17 4 12"/>
                </svg>
              </button>
              <button type="button" class="tool-icon-btn btn-delete" data-action="delete" data-id="${n.id}" title="Sil">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                </svg>
              </button>
            </div>
          </div>

          ${isEditing ? `
            <div class="inline-edit-wrap">
              <textarea id="editArea-${n.id}" class="inline-edit-textarea" data-edit-id="${n.id}">${escapeHtml(n.text)}</textarea>
              <div class="inline-edit-controls">
                <input type="text" id="editClass-${n.id}" class="inline-class-input" value="${escapeHtml(n.classTag || '')}" placeholder="Sınıf (8İ)" />
                <div class="inline-edit-btns">
                  <button type="button" class="btn-edit-cancel" data-action="cancel-edit">Vazgeç</button>
                  <button type="button" class="btn-edit-save" data-action="save-edit" data-id="${n.id}">Kaydet</button>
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

  notesFeed.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const id = btn.dataset.id;

    if (action === 'edit') {
      state.editingNoteId = state.editingNoteId === id ? null : id;
      renderNotes();
    } else if (action === 'cancel-edit') {
      state.editingNoteId = null;
      renderNotes();
    } else if (action === 'save-edit') {
      commitNoteEdit(id);
    } else if (action === 'pin') {
      const item = state.notes.find(x => x.id === id);
      if (item) {
        item.pinned = !item.pinned;
        saveState();
        renderNotes();
        showToast(item.pinned ? 'Not sabitlendi' : 'Sabitleme kaldırıldı');
      }
    } else if (action === 'done') {
      const item = state.notes.find(x => x.id === id);
      if (item) {
        item.done = !item.done;
        saveState();
        renderNotes();
      }
    } else if (action === 'delete') {
      if (state.editingNoteId === id) state.editingNoteId = null;
      state.notes = state.notes.filter(x => x.id !== id);
      saveState();
      renderNotes();
      updateHeroBrief();
      showToast('Not silindi');
    }
  });

  notesFeed.addEventListener('keydown', (e) => {
    const area = e.target.closest('.inline-edit-textarea');
    if (!area) return;
    const id = area.dataset.editId;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      commitNoteEdit(id);
    } else if (e.key === 'Escape') {
      state.editingNoteId = null;
      renderNotes();
    }
  });

  function commitNoteEdit(id) {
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
    updateHeroBrief();
    showToast('Not güncellendi');
  }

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
    segmentedDays.innerHTML = WEEK_DAYS.map((day, idx) => `
      <button type="button" class="seg-day-btn ${state.selectedDay === idx ? 'active' : ''}" data-day="${idx}">${day.slice(0, 3)}</button>
    `).join('');

    document.getElementById('dayTitle').textContent = `${WEEK_DAYS[state.selectedDay]} Programı`;
    const lessons = (state.schedule[state.selectedDay] || []).slice().sort((a, b) => a.time.localeCompare(b.time));

    if (lessons.length === 0) {
      lessonsStack.innerHTML = `
        <div class="empty-state" style="padding:36px 16px;">
          <h3>Ders kaydı yok</h3>
          <p>"+ Ders Ekle" butonundan saat ve sınıf bilgisi girebilirsiniz.</p>
        </div>
      `;
      return;
    }

    lessonsStack.innerHTML = lessons.map((l, idx) => `
      <div class="lesson-card" style="--i:${idx}">
        <div class="lesson-left">
          <span class="lesson-time-pill">${escapeHtml(l.time)}</span>
          <div>
            <div class="lesson-class-name">${escapeHtml(l.className)}</div>
            <div class="lesson-desc">${escapeHtml(l.detail || 'Ders')}</div>
          </div>
        </div>
        <button type="button" class="tool-icon-btn btn-delete" data-action="delete-lesson" data-id="${l.id}" title="Sil">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
          </svg>
        </button>
      </div>
    `).join('');
  }

  segmentedDays.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-day]');
    if (!btn) return;
    state.selectedDay = Number(btn.dataset.day);
    renderSchedule();
  });

  lessonsStack.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action="delete-lesson"]');
    if (!btn) return;
    const id = btn.dataset.id;
    state.schedule[state.selectedDay] = state.schedule[state.selectedDay].filter(x => x.id !== id);
    saveState();
    renderSchedule();
    updateHeroBrief();
    showToast('Ders silindi');
  });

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
    updateHeroBrief();
    closeSheets();
    e.target.reset();
    showToast(`${time} — ${cls} eklendi`);
  });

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
      timerDisplay.classList.remove('running');
      timerToggleBtn.textContent = 'Başlat';
      state.timerSeconds = Number(btn.dataset.sec);
      updateTimerDisplay();
    });
  });

  timerToggleBtn.addEventListener('click', () => {
    if (state.timerRunning) {
      clearInterval(state.timerInterval);
      state.timerRunning = false;
      timerDisplay.classList.remove('running');
      timerToggleBtn.textContent = 'Devam Et';
    } else {
      if (state.timerSeconds <= 0) state.timerSeconds = 300;
      state.timerRunning = true;
      timerDisplay.classList.add('running');
      timerToggleBtn.textContent = 'Duraklat';
      state.timerInterval = setInterval(() => {
        state.timerSeconds--;
        updateTimerDisplay();
        if (state.timerSeconds <= 0) {
          clearInterval(state.timerInterval);
          state.timerRunning = false;
          timerDisplay.classList.remove('running');
          timerToggleBtn.textContent = 'Başlat';
          if (navigator.vibrate) navigator.vibrate([300, 120, 300]);
          showToast('Süre doldu!');
        }
      }, 1000);
    }
  });

  timerResetBtn.addEventListener('click', () => {
    clearInterval(state.timerInterval);
    state.timerRunning = false;
    timerDisplay.classList.remove('running');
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
    const el = document.getElementById(id);
    if (el) el.classList.add('open');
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
  updateHeroBrief();
  updateTimerDisplay();
  checkUpcomingLessons();
  setInterval(() => {
    checkUpcomingLessons();
    updateHeroBrief();
  }, 15000);
});
