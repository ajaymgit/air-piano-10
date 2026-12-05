import {
  FilesetResolver,
  HandLandmarker,
  DrawingUtils
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/+esm";
import { SONGS } from "./songs.js";

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const SCALE_INTERVALS = {
  major: [0, 2, 4, 5, 7, 9, 11],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  pentatonic: [0, 2, 4, 7, 9],
  minor: [0, 2, 3, 5, 7, 8, 10]
};

const midiToName = (m) => `${NOTE_NAMES[m % 12]}${Math.floor(m / 12) - 1}`;
const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

function buildNotePool(scaleKey) {
  const allowed = new Set(SCALE_INTERVALS[scaleKey]);
  const notes = [];
  for (let m = 36; m <= 96; m++) if (allowed.has(m % 12)) notes.push(m);
  return notes;
}

const FINGER_SLOTS = [
  { code: "L5", hand: "Left", tip: 20, pip: 18, mcp: 17 },
  { code: "L4", hand: "Left", tip: 16, pip: 14, mcp: 13 },
  { code: "L3", hand: "Left", tip: 12, pip: 10, mcp: 9 },
  { code: "L2", hand: "Left", tip: 8, pip: 6, mcp: 5 },
  { code: "L1", hand: "Left", tip: 4, pip: 3, mcp: 2 },
  { code: "R1", hand: "Right", tip: 4, pip: 3, mcp: 2 },
  { code: "R2", hand: "Right", tip: 8, pip: 6, mcp: 5 },
  { code: "R3", hand: "Right", tip: 12, pip: 10, mcp: 9 },
  { code: "R4", hand: "Right", tip: 16, pip: 14, mcp: 13 },
  { code: "R5", hand: "Right", tip: 20, pip: 18, mcp: 17 }
];

const video = document.getElementById("webcam");
const canvas = document.getElementById("overlay");
const ctx = canvas.getContext("2d");
const placeholder = document.getElementById("placeholder");
const statusLed = document.getElementById("statusLed");
const statusText = document.getElementById("statusText");
const handsText = document.getElementById("handsText");
const startBtn = document.getElementById("startBtn");
const flipBtn = document.getElementById("flipBtn");
const stopBtn = document.getElementById("stopBtn");
const modeRaiseBtn = document.getElementById("modeRaiseBtn");
const modeFoldBtn = document.getElementById("modeFoldBtn");
const modeSubtitle = document.getElementById("modeSubtitle");
const scaleSelect = document.getElementById("scaleSelect");
const soundSelect = document.getElementById("soundSelect");
const rangeSlider = document.getElementById("rangeSlider");
const rangeBadge = document.getElementById("rangeBadge");
const fullKeyboardEl = document.getElementById("fullKeyboard");
const activeKeysEl = document.getElementById("activeKeys");
const octDownBtn = document.getElementById("octDownBtn");
const stepDownBtn = document.getElementById("stepDownBtn");
const stepUpBtn = document.getElementById("stepUpBtn");
const octUpBtn = document.getElementById("octUpBtn");

const songListEl = document.getElementById("songList");
const playGameBtn = document.getElementById("playGameBtn");
const demoBtn = document.getElementById("demoBtn");
const stopSongBtn = document.getElementById("stopSongBtn");
const songStatusEl = document.getElementById("songStatus");
const speedSlider = document.getElementById("speedSlider");
const speedLabel = document.getElementById("speedLabel");
const scoreVal = document.getElementById("scoreVal");
const comboVal = document.getElementById("comboVal");
const hitsVal = document.getElementById("hitsVal");
const highwayWrap = document.getElementById("highwayWrap");
const highwayCanvas = document.getElementById("highwayCanvas");
const hCtx = highwayCanvas.getContext("2d");
const feedbackToast = document.getElementById("feedbackToast");

let triggerMode = "raise";
let notePool = buildNotePool("major");
let startIndex = Math.max(0, notePool.indexOf(60));
const pressedState = new Array(10).fill(false);
const keyElements = [];

let running = false;

function setTriggerMode(mode) {
  triggerMode = mode;
  modeRaiseBtn.classList.toggle("active", mode === "raise");
  modeFoldBtn.classList.toggle("active", mode === "fold");
  modeSubtitle.textContent =
    mode === "raise"
      ? "Palms facing camera (curled) — raise any finger to play"
      : "Palms facing camera (open) — lightly bend any finger toward camera to play";
  if (running) {
    statusText.textContent = mode === "raise" ? "Live • Raise to play" : "Live • Fold to play";
  }
  pressedState.fill(false);
  confirmFrames.fill(0);
}

modeRaiseBtn.addEventListener("click", () => setTriggerMode("raise"));
modeFoldBtn.addEventListener("click", () => setTriggerMode("fold"));

let audioCtx = null;
function ensureAudio() {
  if (!audioCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AudioCtx();
  }
  if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
  return audioCtx;
}

function playNote(midi) {
  const ac = ensureAudio();
  const now = ac.currentTime;
  const freq = midiToFreq(midi);
  const voice = soundSelect.value;

  const master = ac.createGain();
  master.connect(ac.destination);

  if (voice === "piano") {
    const filter = ac.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(Math.min(freq * 6.5, 4800), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(freq * 1.4, 280), now + 0.9);
    filter.connect(master);

    const o1 = ac.createOscillator();
    const o2 = ac.createOscillator();
    o1.type = "triangle"; o2.type = "sine";
    o1.frequency.setValueAtTime(freq, now);
    o2.frequency.setValueAtTime(freq * 2, now);

    const g2 = ac.createGain();
    g2.gain.setValueAtTime(0.24, now);
    o1.connect(filter);
    o2.connect(g2).connect(filter);

    master.gain.setValueAtTime(0.001, now);
    master.gain.linearRampToValueAtTime(0.26, now + 0.01);
    master.gain.exponentialRampToValueAtTime(0.001, now + 1.15);

    o1.start(now); o2.start(now);
    o1.stop(now + 1.2); o2.stop(now + 1.2);
  } else if (voice === "ep") {
    const o = ac.createOscillator();
    const mod = ac.createOscillator();
    const mg = ac.createGain();
    o.type = "sine"; o.frequency.setValueAtTime(freq, now);
    mod.type = "sine"; mod.frequency.setValueAtTime(freq * 4, now);
    mg.gain.setValueAtTime(freq * 0.32, now);
    mg.gain.exponentialRampToValueAtTime(1, now + 0.38);
    mod.connect(mg).connect(o.frequency);
    o.connect(master);

    master.gain.setValueAtTime(0.001, now);
    master.gain.linearRampToValueAtTime(0.24, now + 0.01);
    master.gain.exponentialRampToValueAtTime(0.001, now + 1.3);

    o.start(now); mod.start(now);
    o.stop(now + 1.35); mod.stop(now + 1.35);
  } else if (voice === "synth") {
    const filter = ac.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(2200, now);
    filter.frequency.exponentialRampToValueAtTime(480, now + 0.5);
    filter.connect(master);

    const o = ac.createOscillator();
    o.type = "sawtooth"; o.frequency.setValueAtTime(freq, now);
    o.connect(filter);

    master.gain.setValueAtTime(0.001, now);
    master.gain.linearRampToValueAtTime(0.14, now + 0.015);
    master.gain.exponentialRampToValueAtTime(0.001, now + 0.6);

    o.start(now); o.stop(now + 0.65);
  } else {
    const o = ac.createOscillator();
    const o2 = ac.createOscillator();
    const g2 = ac.createGain();
    o.type = "sine"; o.frequency.setValueAtTime(freq, now);
    o2.type = "sine"; o2.frequency.setValueAtTime(freq * 3, now);
    g2.gain.setValueAtTime(0.12, now);
    g2.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    o.connect(master);
    o2.connect(g2).connect(master);

    master.gain.setValueAtTime(0.001, now);
    master.gain.linearRampToValueAtTime(0.24, now + 0.005);
    master.gain.exponentialRampToValueAtTime(0.001, now + 1.4);

    o.start(now); o2.start(now);
    o.stop(now + 1.45); o2.stop(now + 1.45);
  }
}

const getActiveNotes = () => notePool.slice(startIndex, startIndex + 10);
const clampStartIndex = (idx) => Math.max(0, Math.min(notePool.length - 10, idx));

function renderKeyboards() {
  startIndex = clampStartIndex(startIndex);
  rangeSlider.max = String(notePool.length - 10);
  rangeSlider.value = String(startIndex);

  const activeNotes = getActiveNotes();
  rangeBadge.textContent = `${midiToName(activeNotes[0])} – ${midiToName(activeNotes[9])}`;

  fullKeyboardEl.innerHTML = "";
  notePool.forEach((midi, idx) => {
    const name = midiToName(midi);
    const el = document.createElement("div");
    el.className = "mini-key";
    if (name.includes("#")) el.classList.add("sharp");
    if (idx >= startIndex && idx < startIndex + 5) el.classList.add("in-window-left");
    else if (idx >= startIndex + 5 && idx < startIndex + 10) el.classList.add("in-window-right");
    el.textContent = name.startsWith("C") && !name.includes("#") ? name : "";
    el.title = `Jump to ${name}`;
    el.addEventListener("click", () => {
      startIndex = clampStartIndex(idx);
      renderKeyboards();
      playNote(midi);
    });
    fullKeyboardEl.appendChild(el);
  });

  activeKeysEl.innerHTML = "";
  keyElements.length = 0;
  activeNotes.forEach((midi, slotIdx) => {
    const slot = FINGER_SLOTS[slotIdx];
    const name = midiToName(midi);
    const key = document.createElement("button");
    key.type = "button";
    key.className = `piano-key ${slot.hand === "Left" ? "left-hand" : "right-hand"}`;
    if (name.includes("#")) key.classList.add("is-sharp");
    key.innerHTML = `<span class="finger-tag">${slot.code}</span><span class="note-tag">${name}</span>`;

    key.addEventListener("pointerdown", () => {
      key.classList.add("pressed");
      handleSlotTrigger(slotIdx);
    });
    const up = () => key.classList.remove("pressed");
    key.addEventListener("pointerup", up);
    key.addEventListener("pointerleave", up);

    activeKeysEl.appendChild(key);
    keyElements.push(key);
  });
}

function shiftRange(delta) {
  startIndex = clampStartIndex(startIndex + delta);
  renderKeyboards();
}

rangeSlider.addEventListener("input", () => {
  startIndex = clampStartIndex(Number(rangeSlider.value));
  renderKeyboards();
});

const octaveStep = () => SCALE_INTERVALS[scaleSelect.value].length;
octDownBtn.addEventListener("click", () => shiftRange(-octaveStep()));
stepDownBtn.addEventListener("click", () => shiftRange(-1));
stepUpBtn.addEventListener("click", () => shiftRange(1));
octUpBtn.addEventListener("click", () => shiftRange(octaveStep()));

scaleSelect.addEventListener("change", () => {
  const curMidi = getActiveNotes()[0] ?? 60;
  notePool = buildNotePool(scaleSelect.value);
  let closest = 0, bestDiff = Infinity;
  notePool.forEach((m, i) => {
    const d = Math.abs(m - curMidi);
    if (d < bestDiff) { bestDiff = d; closest = i; }
  });
  startIndex = clampStartIndex(closest);
  renderKeyboards();
});

window.addEventListener("keydown", (e) => {
  if (e.key === "ArrowLeft") shiftRange(e.shiftKey ? -octaveStep() : -1);
  if (e.key === "ArrowRight") shiftRange(e.shiftKey ? octaveStep() : 1);
});

renderKeyboards();

// --- Songs, Demo Auto-Play & Falling Tiles Piano Game ---
let selectedSong = SONGS[0];
let songMode = null;
let songStartTime = 0;
let songEvents = [];
let songRaf = null;
let score = 0, combo = 0, hits = 0;
let toastTimer = null;

const LEAD_IN_SEC = 1.8;
const FALL_WINDOW_SEC = 2.0;

function renderSongCards() {
  songListEl.innerHTML = "";
  SONGS.forEach((song) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `song-card ${song.id === selectedSong.id ? "selected" : ""}`;
    btn.innerHTML = `<span class="song-name">${song.title}</span><span class="song-meta">${song.meta}</span>`;
    btn.addEventListener("click", () => {
      selectedSong = song;
      renderSongCards();
      if (songMode) stopSong();
    });
    songListEl.appendChild(btn);
  });
}
renderSongCards();

speedSlider.addEventListener("input", () => {
  speedLabel.textContent = `${Number(speedSlider.value).toFixed(1)}x`;
});

function showFeedback(text) {
  feedbackToast.textContent = text;
  feedbackToast.classList.add("show");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => feedbackToast.classList.remove("show"), 420);
}

function updateScoreUI() {
  scoreVal.textContent = String(score);
  comboVal.textContent = String(combo);
  hitsVal.textContent = `${hits}/${songEvents.length}`;
}

function alignKeyboardToSong(song) {
  scaleSelect.value = song.scale;
  notePool = buildNotePool(song.scale);
  const idx = notePool.indexOf(song.startMidi);
  startIndex = clampStartIndex(idx >= 0 ? idx : 14);
  renderKeyboards();
}

function startSong(mode) {
  ensureAudio();
  stopSong();
  alignKeyboardToSong(selectedSong);

  const speed = Number(speedSlider.value);
  const secPerBeat = (60 / selectedSong.bpm) / speed;

  songMode = mode;
  score = 0; combo = 0; hits = 0;
  songEvents = selectedSong.notes.map(([slot, beat]) => ({
    slot,
    time: LEAD_IN_SEC + beat * secPerBeat,
    state: "pending"
  }));
  songStartTime = performance.now() / 1000;

  highwayWrap.classList.add("visible");
  stopSongBtn.disabled = false;
  songStatusEl.textContent = mode === "demo" ? `Demo: ${selectedSong.title}` : `Playing: ${selectedSong.title}`;
  updateScoreUI();
  songLoop();
}

function stopSong() {
  songMode = null;
  if (songRaf) cancelAnimationFrame(songRaf);
  songRaf = null;
  highwayWrap.classList.remove("visible");
  stopSongBtn.disabled = true;
  songStatusEl.textContent = "Ready";
  keyElements.forEach((el) => el.classList.remove("target-hint"));
}

function handleSlotTrigger(slotIdx) {
  const activeNotes = getActiveNotes();
  playNote(activeNotes[slotIdx]);
  if (navigator.vibrate) navigator.vibrate(20);

  if (songMode === "game") {
    const elapsed = performance.now() / 1000 - songStartTime;
    let best = null, bestErr = Infinity;
    for (const ev of songEvents) {
      if (ev.state !== "pending" || ev.slot !== slotIdx) continue;
      const err = Math.abs(ev.time - elapsed);
      if (err < 0.38 && err < bestErr) { best = ev; bestErr = err; }
    }
    if (best) {
      best.state = "hit";
      hits++;
      combo++;
      const pts = bestErr < 0.14 ? 100 : 60;
      score += pts + Math.min(combo * 5, 50);
      showFeedback(bestErr < 0.14 ? `PERFECT +${pts}` : `GOOD +${pts}`);
      updateScoreUI();
    }
  }
}

function songLoop() {
  if (!songMode) return;
  const elapsed = performance.now() / 1000 - songStartTime;

  const rect = highwayCanvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  if (highwayCanvas.width !== Math.round(rect.width * dpr) || highwayCanvas.height !== Math.round(rect.height * dpr)) {
    highwayCanvas.width = Math.round(rect.width * dpr);
    highwayCanvas.height = Math.round(rect.height * dpr);
  }

  hCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const W = rect.width, H = rect.height;
  hCtx.clearRect(0, 0, W, H);

  const laneW = W / 10;
  const hitY = H - 18;

  for (let i = 1; i < 10; i++) {
    hCtx.strokeStyle = i === 5 ? "rgba(36,33,30,0.18)" : "rgba(36,33,30,0.07)";
    hCtx.lineWidth = i === 5 ? 1.5 : 1;
    hCtx.beginPath(); hCtx.moveTo(i * laneW, 0); hCtx.lineTo(i * laneW, H); hCtx.stroke();
  }

  hCtx.fillStyle = "rgba(94, 168, 138, 0.22)";
  hCtx.fillRect(0, hitY - 4, W, 8);
  hCtx.strokeStyle = "#5ea88a";
  hCtx.lineWidth = 1.5;
  hCtx.beginPath(); hCtx.moveTo(0, hitY); hCtx.lineTo(W, hitY); hCtx.stroke();

  keyElements.forEach((el) => el.classList.remove("target-hint"));

  const activeNotes = getActiveNotes();
  let allDone = true;

  for (const ev of songEvents) {
    const dt = ev.time - elapsed;

    if (songMode === "demo" && ev.state === "pending" && dt <= 0) {
      ev.state = "played";
      playNote(activeNotes[ev.slot]);
      const k = keyElements[ev.slot];
      if (k) {
        k.classList.add("pressed");
        setTimeout(() => k.classList.remove("pressed"), 240);
      }
    }

    if (songMode === "game" && ev.state === "pending" && dt < -0.38) {
      ev.state = "missed";
      combo = 0;
      showFeedback("MISS");
      updateScoreUI();
    }

    if (ev.state === "pending") allDone = false;

    if (ev.state === "pending" && dt > -0.15 && dt < 0.35 && keyElements[ev.slot]) {
      keyElements[ev.slot].classList.add("target-hint");
    }

    if ((ev.state === "pending" || ev.state === "hit") && dt < FALL_WINDOW_SEC && dt > -0.25) {
      const progress = 1 - dt / FALL_WINDOW_SEC;
      const tileH = 26;
      const y = progress * hitY - tileH;
      const x = ev.slot * laneW + 4;
      const w = laneW - 8;

      hCtx.fillStyle = ev.state === "hit" ? "#5ea88a" : (ev.slot < 5 ? "#6e85d8" : "#dd7a6b");
      hCtx.beginPath();
      hCtx.roundRect(x, y, w, tileH, 6);
      hCtx.fill();

      hCtx.fillStyle = "#fffdf9";
      hCtx.font = "700 11px JetBrains Mono, monospace";
      hCtx.textAlign = "center";
      hCtx.fillText(midiToName(activeNotes[ev.slot]), x + w / 2, y + 17);
    }
  }

  if (allDone && elapsed > (songEvents[songEvents.length - 1]?.time ?? 0) + 1.1) {
    songStatusEl.textContent = songMode === "demo" ? "Demo finished" : `Done! Score ${score}`;
    showFeedback(songMode === "demo" ? "DEMO COMPLETE" : `FINAL SCORE ${score}`);
    songMode = null;
    stopSongBtn.disabled = true;
    return;
  }

  songRaf = requestAnimationFrame(songLoop);
}

playGameBtn.addEventListener("click", () => startSong("game"));
demoBtn.addEventListener("click", () => startSong("demo"));
stopSongBtn.addEventListener("click", stopSong);

// --- MediaPipe Two-Hand 10-Finger Tracking ---
let handLandmarker = null, stream = null, rafId = null;
let facingMode = "user", lastVideoTime = -1;

function dist2D(a, b) {
  const aspect = (canvas.width && canvas.height) ? canvas.width / canvas.height : 1.6;
  return Math.hypot((a.x - b.x) * aspect, a.y - b.y);
}

// 2-frame debounce counters so single-frame landmark jitter never fires false notes
const confirmFrames = new Array(10).fill(0);

function isFingerActive(lm, slotIdx, slot, wasActive) {
  // Built specifically for palms facing directly toward the camera:
  // Zero drift, immune to moving the hand, works with a light bend (no full curl!).
  let rawActive = false;

  if (slot.tip === 4) {
    // Thumb ratio relative to pinky knuckle (17) vs thumb knuckle (2):
    // Open palm facing camera: ~1.20 - 1.45 | Light inward bend: < 1.02
    const mcpToPinky = dist2D(lm[2], lm[17]) || 0.05;
    const thumbRatio = dist2D(lm[4], lm[17]) / mcpToPinky;

    if (triggerMode === "fold") {
      rawActive = wasActive ? thumbRatio < 1.08 : thumbRatio < 0.98;
    } else {
      rawActive = wasActive ? thumbRatio > 1.06 : thumbRatio > 1.14;
    }
  } else {
    // 4 fingers: MCP->TIP / MCP->PIP ratio (straight = ~1.85-2.05, light bend toward camera < 1.58)
    const mcpToPip = dist2D(lm[slot.mcp], lm[slot.pip]) || 0.03;
    const ext = dist2D(lm[slot.mcp], lm[slot.tip]) / mcpToPip;

    if (triggerMode === "fold") {
      rawActive = wasActive ? ext < 1.66 : ext < 1.54;
    } else {
      // Effortless raise from a curled palm (works cleanly even for ring & pinky!)
      const wristToPip = dist2D(lm[0], lm[slot.pip]) || 0.05;
      const wristRatio = dist2D(lm[0], lm[slot.tip]) / wristToPip;
      const abovePip = lm[slot.tip].y < lm[slot.pip].y - 0.005;
      rawActive = wasActive
        ? (wristRatio > 1.08 && abovePip)
        : (wristRatio > 1.16 && abovePip);
    }
  }

  if (rawActive) {
    confirmFrames[slotIdx] = Math.min(confirmFrames[slotIdx] + 1, 5);
  } else {
    confirmFrames[slotIdx] = 0;
  }

  return wasActive ? rawActive : confirmFrames[slotIdx] >= 2;
}

async function initModel() {
  if (handLandmarker) return;
  statusText.textContent = "Loading hand model...";
  const vision = await FilesetResolver.forVisionTasks(
    "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/wasm"
  );
  const modelUrl =
    "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
  try {
    handLandmarker = await HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: modelUrl, delegate: "GPU" },
      runningMode: "VIDEO", numHands: 2,
      minHandDetectionConfidence: 0.45, minHandPresenceConfidence: 0.45, minTrackingConfidence: 0.45
    });
  } catch {
    handLandmarker = await HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: modelUrl, delegate: "CPU" },
      runningMode: "VIDEO", numHands: 2,
      minHandDetectionConfidence: 0.45, minHandPresenceConfidence: 0.45, minTrackingConfidence: 0.45
    });
  }
}

function stopStream() {
  running = false;
  if (rafId) cancelAnimationFrame(rafId);
  if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
  video.srcObject = null;
}

async function startCamera() {
  const isPortrait = window.innerHeight > window.innerWidth;
  stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: facingMode }, width: { ideal: isPortrait ? 720 : 1280 }, height: { ideal: isPortrait ? 1280 : 720 } },
    audio: false
  });
  video.srcObject = stream;
  video.classList.toggle("mirrored", facingMode === "user");
  await video.play();
  placeholder.style.display = "none";
  running = true; lastVideoTime = -1;
  stopBtn.disabled = false; flipBtn.disabled = false;
  statusLed.classList.add("live");
  statusText.textContent = triggerMode === "raise" ? "Live • Raise to play" : "Live • Fold to play";
  detectLoop();
}

function detectLoop() {
  if (!running) return;
  if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    }
    const results = handLandmarker.detectForVideo(video, performance.now());
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const hands = results.landmarks || [];
    const worldHands = results.worldLandmarks || [];
    const isMirrored = facingMode === "user";
    const activeNotes = getActiveNotes();
    const nextPressed = new Array(10).fill(false);

    const handEntries = hands.map((lm, i) => ({
      lm,
      worldLm: worldHands[i] || null,
      screenX: isMirrored ? 1 - lm[0].x : lm[0].x
    }));
    let leftHand = null, rightHand = null;
    let leftWorld = null, rightWorld = null;
    if (handEntries.length === 2) {
      handEntries.sort((a, b) => a.screenX - b.screenX);
      leftHand = handEntries[0].lm; leftWorld = handEntries[0].worldLm;
      rightHand = handEntries[1].lm; rightWorld = handEntries[1].worldLm;
    } else if (handEntries.length === 1) {
      if (handEntries[0].screenX < 0.5) { leftHand = handEntries[0].lm; leftWorld = handEntries[0].worldLm; }
      else { rightHand = handEntries[0].lm; rightWorld = handEntries[0].worldLm; }
    }

    ctx.save();
    if (isMirrored) { ctx.scale(-1, 1); ctx.translate(-canvas.width, 0); }
    const drawingUtils = new DrawingUtils(ctx);
    if (leftHand) drawingUtils.drawConnectors(leftHand, HandLandmarker.HAND_CONNECTIONS, { color: "#6e85d8", lineWidth: 2.5 });
    if (rightHand) drawingUtils.drawConnectors(rightHand, HandLandmarker.HAND_CONNECTIONS, { color: "#dd7a6b", lineWidth: 2.5 });
    ctx.restore();

    ctx.font = "700 12px JetBrains Mono, monospace";
    ctx.textAlign = "center";

    FINGER_SLOTS.forEach((slot, slotIdx) => {
      const lm = slot.hand === "Left" ? leftHand : rightHand;
      if (!lm) {
        confirmFrames[slotIdx] = 0;
        return;
      }
      const active = isFingerActive(lm, slotIdx, slot, pressedState[slotIdx]);
      nextPressed[slotIdx] = active;

      const tip = lm[slot.tip];
      const x = (isMirrored ? 1 - tip.x : tip.x) * canvas.width;
      const y = tip.y * canvas.height;
      const noteLabel = midiToName(activeNotes[slotIdx]);

      ctx.beginPath();
      ctx.arc(x, y, active ? 10 : 7, 0, Math.PI * 2);
      ctx.fillStyle = active ? "#5ea88a" : (slot.hand === "Left" ? "#6e85d8" : "#dd7a6b");
      ctx.fill();
      ctx.strokeStyle = "#fffdf9"; ctx.lineWidth = 2; ctx.stroke();

      ctx.fillStyle = "rgba(252, 250, 246, 0.92)";
      ctx.beginPath(); ctx.roundRect(x - 18, y - 28, 36, 17, 5); ctx.fill();
      ctx.fillStyle = active ? "#1f4f3c" : "#24211e";
      ctx.fillText(noteLabel, x, y - 15);
    });

    for (let i = 0; i < 10; i++) {
      if (nextPressed[i] && !pressedState[i]) handleSlotTrigger(i);
      pressedState[i] = nextPressed[i];
      if (keyElements[i]) keyElements[i].classList.toggle("pressed", nextPressed[i]);
    }
    handsText.textContent = `${hands.length}/2 hands`;
  }
  rafId = requestAnimationFrame(detectLoop);
}

startBtn.addEventListener("click", async () => {
  startBtn.disabled = true;
  ensureAudio();
  try { await initModel(); await startCamera(); }
  catch (err) { statusText.textContent = `Camera error: ${err.message}`; startBtn.disabled = false; }
});

flipBtn.addEventListener("click", async () => {
  if (!running) return;
  flipBtn.disabled = true; stopStream();
  facingMode = facingMode === "user" ? "environment" : "user";
  try { await startCamera(); }
  catch (err) {
    facingMode = facingMode === "user" ? "environment" : "user";
    statusText.textContent = `Flip failed: ${err.message}`;
    await startCamera().catch(() => {});
  }
});

stopBtn.addEventListener("click", () => {
  stopStream(); ctx.clearRect(0, 0, canvas.width, canvas.height);
  placeholder.style.display = "flex";
  startBtn.disabled = false; stopBtn.disabled = true; flipBtn.disabled = true;
  pressedState.fill(false); confirmFrames.fill(0); keyElements.forEach((el) => el.classList.remove("pressed"));
  statusLed.classList.remove("live");
  statusText.textContent = "Camera idle"; handsText.textContent = "0/2 hands";
});
