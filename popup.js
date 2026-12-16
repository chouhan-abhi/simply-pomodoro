const RING_CIRCUMFERENCE = 2 * Math.PI * 88; // 552.92

const params = new URLSearchParams(window.location.search);
const isPopout = params.get('mode') === 'popout';
if (isPopout) {
  document.documentElement.classList.add('is-popout');
  document.body.classList.add('is-popout');
}

// DOM refs
const timerSection = document.querySelector('.timer-section');
const modeBadge = document.getElementById('modeBadge');
const timerCenter = document.getElementById('timerCenter');
const breakCup = document.getElementById('breakCup');
const timeDisplay = document.getElementById('timeDisplay');
const sessionSub = document.getElementById('sessionSub');
const ringProgress = document.getElementById('ringProgress');

const playPauseBtn = document.getElementById('playPauseBtn');
const playPauseLabel = document.getElementById('playPauseLabel');
const resetBtn = document.getElementById('resetBtn');
const skipBtn = document.getElementById('skipBtn');

const popResetBtn = document.getElementById('popResetBtn');
const popAdd5Btn = document.getElementById('popAdd5Btn');
const popBackBtn = document.getElementById('popBackBtn');
const popoutBtn = document.getElementById('popoutBtn');

const settingsBtn = document.getElementById('settingsBtn');
const settingsModal = document.getElementById('settingsModal');
const closeSettingsBtn = document.getElementById('closeSettingsBtn');
const saveSettingsBtn = document.getElementById('saveSettingsBtn');

const focusMinInput = document.getElementById('focusMinInput');
const shortMinInput = document.getElementById('shortMinInput');
const longMinInput = document.getElementById('longMinInput');
const intervalInput = document.getElementById('intervalInput');
const waterMinInput = document.getElementById('waterMinInput');
const animSelect = document.getElementById('animSelect');
const ambientSelect = document.getElementById('ambientSelect');
const waterToggle = document.getElementById('waterToggle');
const autoStartToggle = document.getElementById('autoStartToggle');
const notifToggle = document.getElementById('notifToggle');
const soundToggle = document.getElementById('soundToggle');

const todoForm = document.getElementById('todoForm');
const todoInput = document.getElementById('todoInput');
const todoList = document.getElementById('todoList');
const todoEmpty = document.getElementById('todoEmpty');

// Ephemeral in-memory task list
let todos = [];
let currentState = null;
let currentSettings = null;
let tickInterval = null;
let lastRenderedTime = '';

function sendBg(type, payload = {}) {
  return chrome.runtime.sendMessage({ type, ...payload });
}

function triggerBounce(el) {
  if (!el) return;
  el.classList.remove('is-bouncing');
  void el.offsetWidth;
  el.classList.add('is-bouncing');
}

function triggerCelebrate() {
  timerCenter.classList.remove('is-celebrating');
  void timerCenter.offsetWidth;
  timerCenter.classList.add('is-celebrating');

  if (breakCup) {
    breakCup.classList.remove('is-shaking');
    void breakCup.offsetWidth;
    breakCup.classList.add('is-shaking');
  }
}

function getModeTotalMs(mode, settings) {
  if (!settings) return 25 * 60 * 1000;
  if (mode === 'short') return settings.shortMinutes * 60 * 1000;
  if (mode === 'long') return settings.longMinutes * 60 * 1000;
  return settings.focusMinutes * 60 * 1000;
}

function formatTime(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function playSoftChime() {
  try {
    const ctx = new AudioContext();
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.12);
      gain.gain.setValueAtTime(0.001, now + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.12 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.12 + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.12);
      osc.stop(now + idx * 0.12 + 0.6);
    });
  } catch {
    // Ignore audio errors if blocked
  }
}

function renderAnimatedDigits(timeStr, animStyle) {
  if (timeStr === lastRenderedTime && timeDisplay.children.length === timeStr.length) {
    return;
  }

  const prev = lastRenderedTime;
  lastRenderedTime = timeStr;

  if (timeDisplay.children.length !== timeStr.length) {
    timeDisplay.innerHTML = '';
    for (let i = 0; i < timeStr.length; i++) {
      const span = document.createElement('span');
      span.className = `digit-slot${timeStr[i] === ':' ? ' colon' : ''}`;
      span.textContent = timeStr[i];
      timeDisplay.appendChild(span);
    }
    return;
  }

  const animClass =
    animStyle === 'scroll' || animStyle === 'type' || animStyle === 'flip'
      ? `anim-${animStyle}`
      : '';

  for (let i = 0; i < timeStr.length; i++) {
    const ch = timeStr[i];
    const span = timeDisplay.children[i];
    if (prev[i] !== ch) {
      span.textContent = ch;
      span.classList.remove('anim-scroll', 'anim-type', 'anim-flip');
      if (animClass && ch !== ':') {
        void span.offsetWidth;
        span.classList.add(animClass);
      }
    }
  }
}

function renderTimer() {
  if (!currentState || !currentSettings) return;

  const remainingMs =
    currentState.status === 'running' && currentState.endTime
      ? Math.max(0, currentState.endTime - Date.now())
      : currentState.remainingMs;

  const totalMs = Math.max(getModeTotalMs(currentState.mode, currentSettings), remainingMs);
  const progress = totalMs > 0 ? Math.min(1, Math.max(0, 1 - remainingMs / totalMs)) : 0;

  renderAnimatedDigits(formatTime(remainingMs), currentSettings.timerAnimation || 'scroll');
  ringProgress.style.strokeDashoffset = `${RING_CIRCUMFERENCE * progress}`;

  let label = 'Start';
  let sub = currentState.mode === 'focus' ? 'Ready' : 'Break time';
  if (currentState.status === 'running') {
    label = 'Pause';
    sub = currentState.mode === 'focus' ? 'Focusing' : 'Resting';
  } else if (currentState.status === 'paused') {
    label = 'Resume';
    sub = 'Paused';
  }

  playPauseLabel.textContent = label;
  playPauseBtn.setAttribute('aria-label', `${label} timer`);
  sessionSub.textContent = sub;

  if (currentState.mode === 'short') {
    modeBadge.textContent = `${currentSettings.shortMinutes} min Break`;
  } else if (currentState.mode === 'long') {
    modeBadge.textContent = `${currentSettings.longMinutes} min Break`;
  } else {
    modeBadge.textContent = 'Focus';
  }

  document.body.dataset.mode = currentState.mode || 'focus';
  document.body.dataset.status = currentState.status || 'idle';
  if (breakCup && (currentState.mode === 'focus' || currentState.status !== 'idle')) {
    breakCup.classList.remove('is-shaking');
  }

  if (currentState.status === 'running' && remainingMs <= 0) {
    sendBg('GET_STATE').then((res) => {
      if (res) applySnapshot(res.state, res.settings);
    });
  }
}

function syncTickLoop() {
  if (tickInterval) {
    clearInterval(tickInterval);
    tickInterval = null;
  }
  if (currentState?.status === 'running') {
    tickInterval = setInterval(renderTimer, 200);
  }
}

function applySnapshot(state, settings, completedJustNow = false) {
  currentState = state;
  currentSettings = settings;
  renderTimer();
  syncTickLoop();
  if (completedJustNow) {
    triggerCelebrate();
    if (settings?.sound) playSoftChime();
  }
}

// Timer Actions
async function handlePlayPause(el) {
  if (!currentState) return;
  triggerBounce(el);
  const action = currentState.status === 'running' ? 'PAUSE' : 'START';
  const res = await sendBg(action);
  if (res) applySnapshot(res.state, res.settings);
}

async function handleReset(el) {
  triggerBounce(el);
  const res = await sendBg('RESET');
  if (res) applySnapshot(res.state, res.settings);
}

async function handleSkip(el) {
  triggerBounce(el);
  const res = await sendBg('SKIP');
  if (res) applySnapshot(res.state, res.settings);
}

function triggerClockRipple(e) {
  if (!timerSection) return;
  const rect = timerSection.getBoundingClientRect();
  const x = e && typeof e.clientX === 'number' ? e.clientX - rect.left : rect.width / 2;
  const y = e && typeof e.clientY === 'number' ? e.clientY - rect.top : rect.height / 2;

  ['', 'secondary'].forEach((variant) => {
    const ripple = document.createElement('span');
    ripple.className = variant ? `clock-ripple ${variant}` : 'clock-ripple';
    ripple.style.left = `${x}px`;
    ripple.style.top = `${y}px`;
    timerSection.appendChild(ripple);
    ripple.addEventListener('animationend', () => ripple.remove(), { once: true });
  });
}

playPauseBtn.addEventListener('click', () => handlePlayPause(playPauseBtn));
resetBtn.addEventListener('click', () => handleReset(resetBtn));
skipBtn.addEventListener('click', () => handleSkip(skipBtn));
timerCenter.addEventListener('click', (e) => {
  triggerClockRipple(e);
  handlePlayPause(timerCenter);
});

// Popout 3 bottom-center buttons
popResetBtn.addEventListener('click', () => handleReset(popResetBtn));
popAdd5Btn.addEventListener('click', async () => {
  triggerBounce(popAdd5Btn);
  const res = await sendBg('ADD_MINUTES', { minutes: 5 });
  if (res) applySnapshot(res.state, res.settings);
});
popBackBtn.addEventListener('click', async () => {
  triggerBounce(popBackBtn);
  try {
    if (chrome.action && chrome.action.openPopup) {
      await chrome.action.openPopup();
    }
  } catch {
    // Ignore if browser blocks opening popup programmatically
  }
  window.close();
});

// Popout trigger from main popup
popoutBtn.addEventListener('click', async () => {
  triggerBounce(popoutBtn);
  await chrome.windows.create({
    url: chrome.runtime.getURL('popup.html?mode=popout'),
    type: 'popup',
    width: 280,
    height: 250,
    focused: true
  });
  window.close();
});

// Ephemeral Todo List
function renderTodos() {
  todoList.innerHTML = '';
  todoEmpty.classList.toggle('hidden', todos.length > 0);

  todos.forEach((item) => {
    const li = document.createElement('li');
    li.className = `todo-item${item.done ? ' done' : ''}`;

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'todo-check';
    checkbox.checked = item.done;
    checkbox.setAttribute('aria-label', `Mark ${item.text}`);
    checkbox.addEventListener('change', () => {
      item.done = checkbox.checked;
      renderTodos();
    });

    const span = document.createElement('span');
    span.className = 'todo-text';
    span.textContent = item.text;
    span.title = item.text;
    span.addEventListener('click', () => {
      item.done = !item.done;
      renderTodos();
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'todo-del';
    delBtn.textContent = '×';
    delBtn.title = 'Remove task';
    delBtn.setAttribute('aria-label', `Remove ${item.text}`);
    delBtn.addEventListener('click', () => {
      todos = todos.filter((t) => t.id !== item.id);
      renderTodos();
    });

    li.append(checkbox, span, delBtn);
    todoList.appendChild(li);
  });
}

todoForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = todoInput.value.trim();
  if (!text) return;
  todos.unshift({ id: crypto.randomUUID(), text, done: false });
  todoInput.value = '';
  renderTodos();
});

// Settings Modal
function openSettings() {
  if (!currentSettings) return;
  triggerBounce(settingsBtn);
  focusMinInput.value = currentSettings.focusMinutes;
  shortMinInput.value = currentSettings.shortMinutes;
  longMinInput.value = currentSettings.longMinutes;
  intervalInput.value = currentSettings.longBreakInterval;
  waterMinInput.value = currentSettings.waterMinutes ?? 30;
  animSelect.value = currentSettings.timerAnimation || 'scroll';
  ambientSelect.value = currentSettings.ambientSound || 'none';
  waterToggle.checked = Boolean(currentSettings.waterReminder ?? true);
  autoStartToggle.checked = Boolean(currentSettings.autoStart);
  notifToggle.checked = Boolean(currentSettings.notifications);
  soundToggle.checked = Boolean(currentSettings.sound);
  settingsModal.classList.remove('hidden');
}

function closeSettings() {
  settingsModal.classList.add('hidden');
}

settingsBtn.addEventListener('click', openSettings);
closeSettingsBtn.addEventListener('click', closeSettings);
settingsModal.addEventListener('click', (e) => {
  if (e.target === settingsModal) closeSettings();
});

saveSettingsBtn.addEventListener('click', async () => {
  triggerBounce(saveSettingsBtn);
  const clamp = (val, min, max, fallback) => {
    const n = parseInt(val, 10);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };

  const nextSettings = {
    focusMinutes: clamp(focusMinInput.value, 1, 120, 25),
    shortMinutes: clamp(shortMinInput.value, 1, 60, 5),
    longMinutes: clamp(longMinInput.value, 1, 60, 15),
    longBreakInterval: clamp(intervalInput.value, 2, 10, 4),
    waterMinutes: clamp(waterMinInput.value, 5, 180, 30),
    timerAnimation: animSelect.value || 'scroll',
    ambientSound: ambientSelect.value || 'none',
    waterReminder: waterToggle.checked,
    autoStart: autoStartToggle.checked,
    notifications: notifToggle.checked,
    sound: soundToggle.checked
  };

  const res = await sendBg('UPDATE_SETTINGS', { settings: nextSettings });
  if (res) applySnapshot(res.state, res.settings);
  closeSettings();
});

// Background state updates
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'STATE_UPDATED') {
    applySnapshot(msg.state, msg.settings, msg.completedJustNow);
  }
});

// Initial load
(async () => {
  renderTodos();
  const res = await sendBg('GET_STATE');
  if (res) applySnapshot(res.state, res.settings);
})();
