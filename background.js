const DEFAULT_SETTINGS = {
  focusMinutes: 25,
  shortMinutes: 5,
  longMinutes: 15,
  longBreakInterval: 4,
  autoStart: false,
  notifications: true,
  sound: true,
  waterReminder: true,
  waterMinutes: 30,
  timerAnimation: 'scroll', // 'scroll' | 'type' | 'flip' | 'none'
  ambientSound: 'none', // 'none' | 'white' | 'tick' | 'typing' | 'rain'
  theme: 'blush'
};

const DEFAULT_STATE = {
  mode: 'focus', // 'focus' | 'short' | 'long'
  status: 'idle', // 'idle' | 'running' | 'paused'
  remainingMs: DEFAULT_SETTINGS.focusMinutes * 60 * 1000,
  endTime: null,
  completedFocusCount: 0
};

const ALARM_END = 'pomodoro-end';
const ALARM_BADGE = 'pomodoro-badge';
const ALARM_WATER = 'water-reminder';

function getModeDurationMs(mode, settings) {
  if (mode === 'short') return settings.shortMinutes * 60 * 1000;
  if (mode === 'long') return settings.longMinutes * 60 * 1000;
  return settings.focusMinutes * 60 * 1000;
}

async function loadData() {
  const res = await chrome.storage.local.get(['settings', 'timerState']);
  const settings = { ...DEFAULT_SETTINGS, ...(res.settings || {}) };
  const state = { ...DEFAULT_STATE, ...(res.timerState || {}) };
  return { settings, state };
}

async function saveState(state) {
  await chrome.storage.local.set({ timerState: state });
}

async function saveSettings(settings) {
  await chrome.storage.local.set({ settings });
}

function getLiveRemainingMs(state) {
  if (state.status === 'running' && state.endTime) {
    return Math.max(0, state.endTime - Date.now());
  }
  return state.remainingMs;
}

async function updateBadge(state) {
  const remainingMs = getLiveRemainingMs(state);
  if (state.status === 'idle') {
    await chrome.action.setBadgeText({ text: '' });
    return;
  }
  const mins = Math.ceil(remainingMs / 60000);
  const text = mins > 0 ? `${mins}m` : '<1m';
  const color = state.mode === 'focus' ? '#E8999A' : '#8FC1A9';
  await chrome.action.setBadgeBackgroundColor({ color });
  await chrome.action.setBadgeText({ text });
}

function broadcastState(state, settings, completedJustNow = false) {
  chrome.runtime.sendMessage({
    type: 'STATE_UPDATED',
    state: { ...state, remainingMs: getLiveRemainingMs(state) },
    settings,
    completedJustNow
  }).catch(() => {
    // Popup / popout may not be open; ignore
  });
}

async function scheduleAlarms(endTime) {
  await chrome.alarms.clear(ALARM_END);
  await chrome.alarms.clear(ALARM_BADGE);
  await chrome.alarms.create(ALARM_END, { when: endTime });
  await chrome.alarms.create(ALARM_BADGE, { periodInMinutes: 1 });
}

async function clearAlarms() {
  await chrome.alarms.clear(ALARM_END);
  await chrome.alarms.clear(ALARM_BADGE);
}

async function syncWaterAlarm(settings) {
  await chrome.alarms.clear(ALARM_WATER);
  if (settings.waterReminder) {
    const mins = Math.max(1, Number(settings.waterMinutes) || 30);
    await chrome.alarms.create(ALARM_WATER, { periodInMinutes: mins });
  }
}

let creatingOffscreen = null;

async function hasOffscreenDoc() {
  if (chrome.runtime.getContexts) {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT']
    });
    return contexts.length > 0;
  }
  return false;
}

async function ensureOffscreenDoc() {
  if (await hasOffscreenDoc()) return;
  if (creatingOffscreen) {
    await creatingOffscreen;
    return;
  }
  creatingOffscreen = chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: ['AUDIO_PLAYBACK'],
    justification: 'Play ambient focus sounds in the background'
  });
  try {
    await creatingOffscreen;
  } finally {
    creatingOffscreen = null;
  }
}

async function syncAmbientAudio(state, settings) {
  const shouldPlay =
    state.mode === 'focus' &&
    state.status === 'running' &&
    settings.ambientSound &&
    settings.ambientSound !== 'none';

  try {
    if (shouldPlay) {
      await ensureOffscreenDoc();
      await chrome.runtime.sendMessage({
        target: 'offscreen',
        type: 'AMBIENT_START',
        sound: settings.ambientSound
      });
    } else if (await hasOffscreenDoc()) {
      await chrome.runtime.sendMessage({
        target: 'offscreen',
        type: 'AMBIENT_STOP'
      });
    }
  } catch {
    // Ignore transient offscreen messaging errors
  }
}

async function handleTimerComplete() {
  const { settings, state } = await loadData();
  const prevMode = state.mode;

  let nextCount = state.completedFocusCount;
  let nextMode = 'focus';
  if (prevMode === 'focus') {
    nextCount += 1;
    nextMode = nextCount % settings.longBreakInterval === 0 ? 'long' : 'short';
  }

  const nextDuration = getModeDurationMs(nextMode, settings);
  const nextState = {
    mode: nextMode,
    status: settings.autoStart ? 'running' : 'idle',
    remainingMs: nextDuration,
    endTime: settings.autoStart ? Date.now() + nextDuration : null,
    completedFocusCount: nextCount
  };

  await saveState(nextState);
  if (nextState.status === 'running') {
    await scheduleAlarms(nextState.endTime);
  } else {
    await clearAlarms();
  }
  await updateBadge(nextState);
  await syncAmbientAudio(nextState, settings);

  if (settings.notifications) {
    const title = prevMode === 'focus' ? 'Focus session complete!' : 'Break is over!';
    const message =
      nextMode === 'focus'
        ? 'Time to gently return to focus.'
        : nextMode === 'long'
          ? 'Great work! Enjoy a long break.'
          : 'Take a short, refreshing break.';
    chrome.notifications.create({
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title,
      message,
      priority: 1
    });
  }

  broadcastState(nextState, settings, true);
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === ALARM_END) {
    await handleTimerComplete();
  } else if (alarm.name === ALARM_BADGE) {
    const { state } = await loadData();
    if (state.status === 'running') {
      if (getLiveRemainingMs(state) <= 0) {
        await handleTimerComplete();
      } else {
        await updateBadge(state);
      }
    }
  } else if (alarm.name === ALARM_WATER) {
    const { settings } = await loadData();
    if (settings.waterReminder) {
      chrome.notifications.create({
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title: 'Hydration reminder',
        message: 'Time for a quick sip of water.',
        priority: 0
      });
    }
  }
});

chrome.runtime.onInstalled.addListener(async () => {
  const { settings, state } = await loadData();
  await saveSettings(settings);
  await saveState(state);
  await updateBadge(state);
  await syncWaterAlarm(settings);
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    const { settings, state } = await loadData();

    // Catch up if timer expired while service worker was asleep
    if (state.status === 'running' && getLiveRemainingMs(state) <= 0 && msg.type === 'GET_STATE') {
      await handleTimerComplete();
      const updated = await loadData();
      sendResponse({
        state: { ...updated.state, remainingMs: getLiveRemainingMs(updated.state) },
        settings: updated.settings
      });
      return;
    }

    switch (msg.type) {
      case 'GET_STATE': {
        sendResponse({
          state: { ...state, remainingMs: getLiveRemainingMs(state) },
          settings
        });
        break;
      }
      case 'START': {
        if (state.status === 'running') {
          sendResponse({ state: { ...state, remainingMs: getLiveRemainingMs(state) }, settings });
          return;
        }
        const rem = state.remainingMs > 0 ? state.remainingMs : getModeDurationMs(state.mode, settings);
        const endTime = Date.now() + rem;
        const nextState = { ...state, status: 'running', remainingMs: rem, endTime };
        await saveState(nextState);
        await scheduleAlarms(endTime);
        await updateBadge(nextState);
        await syncAmbientAudio(nextState, settings);
        broadcastState(nextState, settings);
        sendResponse({ state: nextState, settings });
        break;
      }
      case 'PAUSE': {
        if (state.status !== 'running') {
          sendResponse({ state, settings });
          return;
        }
        const rem = getLiveRemainingMs(state);
        const nextState = { ...state, status: 'paused', remainingMs: rem, endTime: null };
        await saveState(nextState);
        await clearAlarms();
        await updateBadge(nextState);
        await syncAmbientAudio(nextState, settings);
        broadcastState(nextState, settings);
        sendResponse({ state: nextState, settings });
        break;
      }
      case 'RESET': {
        const rem = getModeDurationMs(state.mode, settings);
        const nextState = { ...state, status: 'idle', remainingMs: rem, endTime: null };
        await saveState(nextState);
        await clearAlarms();
        await updateBadge(nextState);
        await syncAmbientAudio(nextState, settings);
        broadcastState(nextState, settings);
        sendResponse({ state: nextState, settings });
        break;
      }
      case 'SWITCH_MODE': {
        const nextMode = msg.mode || 'focus';
        const rem = getModeDurationMs(nextMode, settings);
        const nextState = { ...state, mode: nextMode, status: 'idle', remainingMs: rem, endTime: null };
        await saveState(nextState);
        await clearAlarms();
        await updateBadge(nextState);
        await syncAmbientAudio(nextState, settings);
        broadcastState(nextState, settings);
        sendResponse({ state: nextState, settings });
        break;
      }
      case 'SKIP': {
        let nextCount = state.completedFocusCount;
        let nextMode = 'focus';
        if (state.mode === 'focus') {
          nextCount += 1;
          nextMode = nextCount % settings.longBreakInterval === 0 ? 'long' : 'short';
        }
        const rem = getModeDurationMs(nextMode, settings);
        const nextState = {
          ...state,
          mode: nextMode,
          status: 'idle',
          remainingMs: rem,
          endTime: null,
          completedFocusCount: nextCount
        };
        await saveState(nextState);
        await clearAlarms();
        await updateBadge(nextState);
        await syncAmbientAudio(nextState, settings);
        broadcastState(nextState, settings);
        sendResponse({ state: nextState, settings });
        break;
      }
      case 'ADD_MINUTES': {
        const addMs = (msg.minutes || 5) * 60 * 1000;
        if (state.status === 'running' && state.endTime) {
          const nextEnd = state.endTime + addMs;
          const rem = Math.max(0, nextEnd - Date.now());
          const nextState = { ...state, endTime: nextEnd, remainingMs: rem };
          await saveState(nextState);
          await scheduleAlarms(nextEnd);
          await updateBadge(nextState);
          broadcastState(nextState, settings);
          sendResponse({ state: nextState, settings });
        } else {
          const rem = (state.remainingMs || 0) + addMs;
          const nextState = { ...state, remainingMs: rem };
          await saveState(nextState);
          await updateBadge(nextState);
          broadcastState(nextState, settings);
          sendResponse({ state: nextState, settings });
        }
        break;
      }
      case 'UPDATE_SETTINGS': {
        const nextSettings = { ...settings, ...(msg.settings || {}) };
        await saveSettings(nextSettings);
        await syncWaterAlarm(nextSettings);
        let nextState = state;
        if (state.status === 'idle') {
          nextState = {
            ...state,
            remainingMs: getModeDurationMs(state.mode, nextSettings)
          };
          await saveState(nextState);
        }
        await syncAmbientAudio(nextState, nextSettings);
        broadcastState(nextState, nextSettings);
        sendResponse({ state: { ...nextState, remainingMs: getLiveRemainingMs(nextState) }, settings: nextSettings });
        break;
      }
      default:
        sendResponse({ state: { ...state, remainingMs: getLiveRemainingMs(state) }, settings });
    }
  })();
  return true;
});
