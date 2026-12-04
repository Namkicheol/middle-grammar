(() => {
  const audio = document.querySelector("#game-music");
  const toggle = document.querySelector("#music-toggle");
  const trackCount = 6;
  const saved = new Map();
  let session = "", preference = "", track = 0, enabled = false, needsTap = false;
  let requestId = 0;
  let effectsContext;
  const cues = {
    correct: { type: "sine", notes: [659.25, 783.99], volume: 0.20 },
    wrong: { type: "triangle", notes: [293.66, 246.94], volume: 0.12 },
    hint: { type: "sine", notes: [523.25, 698.46], volume: 0.14 },
    complete: { type: "sine", notes: [523.25, 659.25, 783.99, 1046.5], volume: 0.18 },
  };

  function unlockEffects() {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    try {
      effectsContext ??= new AudioContext();
      if (effectsContext.state === "suspended") effectsContext.resume().catch(() => {});
    } catch {}
  }

  function feedback(kind) {
    if (!session || !enabled || document.hidden) return;
    unlockEffects();
    if (effectsContext?.state !== "running") return;
    const { type, notes, volume } = cues[kind];
    const start = effectsContext.currentTime;
    notes.forEach((frequency, index) => {
      const tone = effectsContext.createOscillator();
      const gain = effectsContext.createGain();
      const at = start + index * 0.10;
      tone.type = type;
      tone.frequency.value = frequency;
      tone.connect(gain);
      gain.connect(effectsContext.destination);
      gain.gain.setValueAtTime(0.001, at);
      gain.gain.linearRampToValueAtTime(volume, at + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.15);
      tone.start(at);
      tone.stop(at + 0.16);
    });
  }

  function recall(key) {
    try { return localStorage.getItem(key) ?? saved.get(key); }
    catch { return saved.get(key); }
  }
  function remember(key, value) {
    saved.set(key, String(value));
    try { localStorage.setItem(key, String(value)); } catch {}
  }

  function paint() {
    toggle.hidden = !session;
    const on = enabled && !needsTap;
    toggle.setAttribute("aria-pressed", String(on));
    toggle.textContent = on ? "♫ 소리 켜짐" : "♫ 소리 켜기";
  }

  function pause() {
    requestId++;
    audio.pause();
  }
  function play() {
    if (!session || !enabled || document.hidden) return;
    const id = ++requestId;
    needsTap = false;
    paint();
    if (!audio.getAttribute("src")) audio.src = `audio/track-${track}.mp3`;
    audio.play().catch(() => {
      if (id !== requestId) return;
      needsTap = true;
      paint();
    });
  }
  function stop() {
    pause();
    session = "";
    enabled = needsTap = false;
    if (audio.hasAttribute("src")) {
      audio.removeAttribute("src");
      audio.load();
    }
    paint();
  }
  function prepareStudentAudio() {
    if (session || recall("pw-music-student") === "off") return;
    unlockEffects();
    // A brief silent sample unlocks this media element on the join gesture.
    // The first classroom round arrives later through polling.
    audio.src = "data:audio/wav;base64,UklGRnQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YVAAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==";
    audio.play().catch(() => {});
  }
  function start(key, level, role) {
    if (key === session) return;
    stop();
    session = key;
    // Each student keeps their own classroom mute preference.
    const student = role === "student";
    preference = `pw-music-${student ? "student" : "main"}`;
    const setting = recall(preference);
    enabled = setting !== "off";
    const startKey = `pw-music-start-${role}-${level}`;
    const previous = Number(recall(startKey)) || 0;
    const band = role === "solo" ? Math.floor((level - 1) / 10)
      : level <= 3 ? 0 : level <= 7 ? 1 : 2;
    const first = band * 2 + 1;
    track = first + (level - 1) % 2;
    if (previous === first) track = first + 1;
    if (previous === first + 1) track = first;
    remember(startKey, track);
    audio.volume = 0.22;
    if (enabled) unlockEffects();
    paint();
    play();
  }

  toggle.addEventListener("click", () => {
    if (!session) return;
    enabled = !enabled || needsTap;
    remember(preference, enabled ? "on" : "off");
    if (enabled) { unlockEffects(); play(); }
    else { pause(); paint(); }
  });
  audio.addEventListener("ended", () => {
    if (!session || !enabled) return;
    track = track % trackCount + 1;
    audio.src = `audio/track-${track}.mp3`;
    play();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pause();
    else play();
  });
  window.addEventListener("pagehide", pause);
  window.addEventListener("pageshow", (event) => { if (event.persisted) play(); });
  globalThis.pictureWordMusic = { start, stop, prepareStudentAudio, feedback };
})();
