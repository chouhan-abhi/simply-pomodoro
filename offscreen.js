let audioCtx = null;
let masterGain = null;
let activeCleanup = null;
let currentSound = 'none';

function ensureAudio() {
  if (!audioCtx) {
    audioCtx = new AudioContext();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = 0.25;
    masterGain.connect(audioCtx.destination);
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
}

function stopCurrent() {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
  currentSound = 'none';
}

function startNoise(type) {
  ensureAudio();
  const bufferSize = audioCtx.sampleRate * 3;
  const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
  const data = buffer.getChannelData(0);

  // Soft pink-ish / brown-ish noise so it's warm and soothing
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < bufferSize; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + white * 0.099046;
    b1 = 0.96300 * b1 + white * 0.2965164;
    b2 = 0.57000 * b2 + white * 1.0526913;
    data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.14;
  }

  const src = audioCtx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;

  const filter = audioCtx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = type === 'rain' ? 950 : 1600;

  const gain = audioCtx.createGain();
  gain.gain.value = type === 'rain' ? 0.55 : 0.4;

  src.connect(filter);
  filter.connect(gain);
  gain.connect(masterGain);
  src.start();

  return () => {
    try {
      src.stop();
      src.disconnect();
      filter.disconnect();
      gain.disconnect();
    } catch {
      // Ignore cleanup errors
    }
  };
}

function startTicking() {
  ensureAudio();
  let isTock = false;

  const playTick = () => {
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    const filter = audioCtx.createBiquadFilter();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isTock ? 620 : 780, now);
    osc.frequency.exponentialRampToValueAtTime(180, now + 0.025);
    isTock = !isTock;

    filter.type = 'lowpass';
    filter.frequency.value = 1200;

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.28, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.05);
  };

  playTick();
  const timer = setInterval(playTick, 1000);
  return () => clearInterval(timer);
}

function startTyping() {
  ensureAudio();
  let timeoutId = null;
  let stopped = false;

  const playKeystroke = () => {
    if (stopped || !audioCtx) return;
    const now = audioCtx.currentTime;

    // Short filtered noise burst + subtle low thud for soft mechanical key press
    const len = Math.floor(audioCtx.sampleRate * 0.025);
    const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.25));
    }

    const src = audioCtx.createBufferSource();
    src.buffer = buf;

    const filter = audioCtx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 900 + Math.random() * 700;
    filter.Q.value = 1.4;

    const gain = audioCtx.createGain();
    gain.gain.value = 0.25 + Math.random() * 0.15;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(masterGain);
    src.start(now);

    // Natural typing cadence with occasional short pauses
    const nextDelay = Math.random() < 0.15 ? 320 + Math.random() * 350 : 95 + Math.random() * 140;
    timeoutId = setTimeout(playKeystroke, nextDelay);
  };

  playKeystroke();
  return () => {
    stopped = true;
    if (timeoutId) clearTimeout(timeoutId);
  };
}

function startSound(sound) {
  if (sound === currentSound && activeCleanup) return;
  stopCurrent();
  if (!sound || sound === 'none') return;

  currentSound = sound;
  if (sound === 'white' || sound === 'rain') {
    activeCleanup = startNoise(sound);
  } else if (sound === 'tick') {
    activeCleanup = startTicking();
  } else if (sound === 'typing') {
    activeCleanup = startTyping();
  }
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.target !== 'offscreen') return;
  if (msg.type === 'AMBIENT_START') {
    startSound(msg.sound);
  } else if (msg.type === 'AMBIENT_STOP') {
    stopCurrent();
  }
});
