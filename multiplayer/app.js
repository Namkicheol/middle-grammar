import { ApiError, createRoomSocket, roomApi } from "./api.js";
import { ClassroomHost } from "./classroom-host.js";
import { initResultPresentation, updateResultPresentation } from "./results.js";
import { createEscapePuzzleDraft, updateEscapePuzzleDraft, escapePuzzleCode, escapeRoomExperienceHtml } from "./escape-game.js";
import { muteTreasureEffects, playTreasureEffect } from "./treasure-effects.js";

const SESSION_PLAYER_ID = "mg.multiplayer.playerId";
const SESSION_RESUME_TOKEN = "mg.multiplayer.resumeToken";
const SESSION_ROOM_CODE = "mg.multiplayer.studentRoomCode";
const LOCAL_SET_KEY = "mg.multiplayer.localSet";
const TEACHER_SETUP_KEY = "mg.multiplayer.teacherSetup";
const GAME_SOUND_KEY = "mg.multiplayer.soundMuted";
const SPACE_MUSIC_KEY = "mg.multiplayer.spaceMusicMuted";
let kartJoinMode = "";
let kartJoinLookupSeq = 0;
let kartJoinDesign = ["teal", "red", "yellow"].includes(localStorage.getItem("grammar-kart-design")) ? localStorage.getItem("grammar-kart-design") : "teal";
let kartJoinColor = ["cyan", "coral", "gold", "violet", "lime", "pink"].includes(localStorage.getItem("grammar-kart-color")) ? localStorage.getItem("grammar-kart-color") : "cyan";
const kartPaint = { cyan: "#35d6dc", coral: "#f65b65", gold: "#ffd04e", violet: "#a879ed", lime: "#94db64", pink: "#ef8bc0" };
const kartJoinImages = new Map();

const gameAudio = (() => {
  let context;
  let musicTimer = null;
  let musicStep = 0;
  let musicReady = false;
  let musicAudio = null;
  const assetAudio = {};
  const assetRoot = "./assets/space-raiders/audio/";
  const assetByKind = {
    correct: "select.ogg", planet: "reveal.ogg", reward: "reveal.ogg", win: "reveal.ogg",
    steal: "reveal.ogg", swap: "angel.ogg", shield: "shield.ogg", angel: "angel.ogg", bomb: "bomb.ogg",
  };
  const muted = () => localStorage.getItem(GAME_SOUND_KEY) === "1";
  const musicMuted = () => localStorage.getItem(SPACE_MUSIC_KEY) === "1";
  const unlock = async () => {
    if (muted() && musicMuted()) return false;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return false;
    context ||= new AudioContext();
    if (context.state === "suspended") await context.resume();
    return context.state === "running";
  };
  const tone = async (kind) => {
    if (muted()) return;
    const assetName = assetByKind[kind];
    if (assetName && typeof Audio !== "undefined") {
      try {
        assetAudio[kind] ||= new Audio(`${assetRoot}${assetName}`);
        assetAudio[kind].currentTime = 0;
        assetAudio[kind].volume = kind === "bomb" ? .34 : .22;
        await assetAudio[kind].play();
        return;
      } catch {
        // The short WebAudio cue below is a local fallback for blocked asset playback.
      }
    }
    if (!(await unlock())) return;
    const phrases = {
      correct: [[659, 0, .09], [784, .1, .15]], wrong: [[294, 0, .12], [247, .13, .18]],
      reward: [[523, 0, .08], [659, .09, .08], [988, .18, .22]], move: [[392, 0, .07], [494, .07, .08]],
      clue: [[440, 0, .08], [659, .09, .14]], unlock: [[392, 0, .1], [523, .11, .1], [784, .23, .28]], start: [[330, 0, .08], [440, .1, .08], [660, .2, .17]],
      planet: [[392, 0, .08], [587, .1, .1], [880, .22, .24]], steal: [[220, 0, .09], [330, .1, .09], [196, .21, .24]], swap: [[494, 0, .08], [370, .1, .08], [740, .2, .25]], win: [[523, 0, .09], [659, .1, .09], [784, .2, .09], [1047, .31, .32]],
    };
    const now = context.currentTime + .015;
    (phrases[kind] || phrases.move).forEach(([frequency, offset, duration]) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = kind === "wrong" ? "triangle" : "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(.0001, now + offset);
      gain.gain.exponentialRampToValueAtTime(.13, now + offset + .012);
      gain.gain.exponentialRampToValueAtTime(.0001, now + offset + duration);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(now + offset); oscillator.stop(now + offset + duration + .02);
    });
  };
  const startMusic = async () => {
    if (musicMuted() || document.hidden || musicTimer || (musicAudio && !musicAudio.paused)) return;
    if (typeof Audio !== "undefined") {
      try {
        musicAudio ||= new Audio(`${assetRoot}../vendor/8bit-spaceshooter.mp3`);
        musicAudio.loop = true;
        musicAudio.volume = .16;
        await musicAudio.play();
        musicReady = true;
        return;
      } catch {
        // Keep the lightweight synth fallback when a browser blocks the file.
      }
    }
    if (!(await unlock())) return;
    musicReady = true;
    const notes = [220, 277, 330, 415, 330, 277, 247, 330];
    const tick = () => {
      if (muted() || document.hidden || !context || context.state !== "running") return;
      const now = context.currentTime + .015;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "triangle";
      oscillator.frequency.value = notes[musicStep % notes.length];
      gain.gain.setValueAtTime(.0001, now);
      gain.gain.exponentialRampToValueAtTime(.035, now + .025);
      gain.gain.exponentialRampToValueAtTime(.0001, now + .31);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(now); oscillator.stop(now + .34);
      musicStep += 1;
    };
    tick();
    musicTimer = window.setInterval(tick, 380);
  };
  const stopMusic = () => {
    if (musicTimer) window.clearInterval(musicTimer);
    musicTimer = null;
    musicAudio?.pause();
  };
  const sync = () => {
    const preference = muted();
    if (preference) {
      Object.values(assetAudio).forEach((audio) => audio.pause());
    }
    if (musicMuted()) stopMusic();
    muteTreasureEffects(context, preference);
    document.querySelectorAll("[data-game-sound-toggle]").forEach((button) => {
      const escape = document.querySelector(".escape-layout") ? window.EscapeAudio : null;
      if (escape && escape.isMuted() !== preference) escape.setMuted(preference);
      button.setAttribute("aria-pressed", String(preference));
      button.setAttribute("aria-label", preference ? "경기 효과음 켜기" : "경기 효과음 끄기");
      button.textContent = preference ? "🔇 소리" : "🔊 소리";
    });
    document.querySelectorAll("[data-space-music-toggle]").forEach((button) => {
      const musicPreference = musicMuted();
      button.setAttribute("aria-pressed", String(musicPreference));
      button.setAttribute("aria-label", musicPreference ? "배경 음악 켜기" : "배경 음악 끄기");
      button.textContent = musicPreference ? "🔇 음악" : "🎵 음악";
    });
  };
  return { unlock, tone, muted, sync, startMusic, stopMusic, musicReady: () => musicReady, context: () => context };
})();

function escapeAudioInstance() {
  return typeof window !== "undefined" && window.EscapeAudio ? window.EscapeAudio : null;
}

function escapeModeActive() {
  return roomMode() === "grammar_escape";
}

function playModeSound(kind) {
  if (escapeModeActive() && document.querySelector(".escape-layout")) {
    const audio = escapeAudioInstance();
    if (audio) {
      if (kind === "start") {
        if (!state.escapeAmbientBlocked && state.connectionState === "connected" && roomStatus() === "playing" && !escapeState()?.escapedAt) audio.startAmbient?.();
      } else {
        const sound = { correct: "pickup", wrong: "wrong", reward: "pickup", move: "step", clue: "pickup", unlock: "unlock", planet: "pickup", steal: "click", swap: "unlock", win: "win" }[kind] || "click";
        audio.play?.(sound);
      }
      return;
    }
  }
  gameAudio.tone(kind).catch(() => {});
}

function unlockPageAudio() {
  const audio = document.querySelector(".escape-layout") ? escapeAudioInstance() : null;
  if (audio) Promise.resolve(audio.unlock?.()).then(() => {
    if (!state.escapeAmbientBlocked && state.connectionState === "connected" && roomStatus() === "playing" && !escapeState()?.escapedAt) audio.startAmbient?.();
  }).catch(() => {});
  else gameAudio.unlock().then(() => {
    if (roomMode() === "space_raiders" && roomStatus() === "playing") gameAudio.startMusic();
  }).catch(() => {});
}

document.addEventListener("pointerdown", unlockPageAudio, { capture: true, passive: true });
document.addEventListener("keydown", unlockPageAudio, { capture: true });
document.addEventListener("click", (event) => {
  if (event.target.closest("[data-space-music-toggle]")) {
    const nextMuted = localStorage.getItem(SPACE_MUSIC_KEY) !== "1";
    localStorage.setItem(SPACE_MUSIC_KEY, nextMuted ? "1" : "0");
    gameAudio.sync();
    if (!nextMuted && roomMode() === "space_raiders" && roomStatus() === "playing") gameAudio.startMusic();
    return;
  }
  if (!event.target.closest("[data-game-sound-toggle]")) return;
  const escape = document.querySelector(".escape-layout") ? escapeAudioInstance() : null;
  const nextMuted = escape ? !escape.isMuted() : !gameAudio.muted();
  localStorage.setItem(GAME_SOUND_KEY, nextMuted ? "1" : "0");
  if (escape) {
    escape.setMuted(nextMuted);
    if (!nextMuted) Promise.resolve(escape.unlock?.()).then(() => {
      if (!state.escapeAmbientBlocked && state.connectionState === "connected" && roomStatus() === "playing" && !escapeState()?.escapedAt) escape.startAmbient?.();
    }).catch(() => {});
  }
  gameAudio.sync();
  if (roomMode() === "grammar_kart") kartFrame?.contentWindow?.postMessage({ type: "grammar-kart-mute", muted: nextMuted }, kartSiteOrigin());
  if (!escape && !nextMuted) {
    gameAudio.tone("start").catch(() => {});
    if (roomMode() === "space_raiders" && roomStatus() === "playing") gameAudio.startMusic();
  }
});
gameAudio.sync();

const UNIT_OPTIONS = {
  g1: [
    ["g1-l1-be-verb", "L1 · be동사"],
    ["g1-l1-general-verb", "L1 · 일반동사"],
    ["g1-l2-present-progressive", "L2 · 현재진행형"],
    ["g1-l2-gerund", "L2 · 동명사"],
    ["g1-l3-past-tense", "L3 · be·일반동사 과거형"],
    ["g1-l3-when", "L3 · when"],
    ["g1-l4-to-infinitive", "L4 · to부정사"],
    ["g1-l4-will-should", "L4 · will / should"],
    ["g1-l5-reflexive", "L5 · 재귀대명사"],
    ["g1-l5-to-infinitive", "L5 · 목적의 to부정사"],
    ["g1-l6-sensory-verbs", "L6 · 감각동사"],
    ["g1-l6-because", "L6 · because"],
    ["g1-l7-make-adjective", "L7 · make+형용사"],
    ["g1-l7-that", "L7 · 접속사 that"],
    ["g1-l8-exclamation", "L8 · 감탄문"],
    ["g1-l8-something-adjective", "L8 · -thing+형용사"],
    ["g1-verb-forms", "보충 · 동사의 3단 변화"],
  ],
  g2: [
    ["g2-l1-give", "L1 · 수여동사"],
    ["g2-l1-relative-pronoun", "L1 · 관계대명사"],
    ["g2-l2-present-perfect", "L2 · 현재완료"],
    ["g2-l2-comparative", "L2 · 비교급·최상급"],
    ["g2-l3-adjective-to-infinitive", "L3 · 형용사 to부정사"],
    ["g2-l3-if", "L3 · if"],
    ["g2-l4-so-that", "L4 · so~that"],
    ["g2-l4-passive", "L4 · 수동태"],
    ["g2-l5-object-to-infinitive", "L5 · 동사+목적어+to부정사"],
    ["g2-l5-object-relative-pronoun", "L5 · 목적격 관계대명사"],
    ["g2-l6-perception-verb", "L6 · 지각동사"],
    ["g2-l6-indirect-question", "L6 · 간접의문문"],
    ["g2-l7-causative", "L7 · 사역동사"],
    ["g2-l7-as-as", "L7 · 원급 비교"],
    ["g2-l8-dummy-it", "L8 · 가주어 it"],
    ["g2-l8-wh-to-infinitive", "L8 · 의문사+to부정사"],
  ],
};

const GAME_MODES = [
  { value: "grammar_kart", title: "Grammar Grand Prix", description: "직접 조향하고 문법 터보로 추월하는 반 전체 레이스!", tag: "문법 레이싱", image: kartAssetUrl("assets/art/solo-cover.webp") },
  { value: "score_race", title: "스피드 점수전", description: "빠른 연속 정답으로 콤보 순위를 뒤집어요.", tag: "개인 경쟁", image: "./assets/arcade-20260908/speed.webp" },
  { value: "space_raiders", title: "우주 약탈단", description: "정답 뒤 미지의 행성을 고르고, 에너지를 훔치거나 교환해 순위를 뒤집어요.", tag: "우주 약탈", image: "./assets/space-raiders/space-raiders-cover.png" },
  { value: "boss_battle", title: "문법 보스전", description: "정답 공격과 강화 선택으로 보스 패턴을 돌파해요.", tag: "액션", image: "./assets/arcade-20260908/boss.webp" },
  { value: "bubble_battle", title: "버블 배틀", description: "버블 연사와 퀴즈 크리티컬로 전장을 밀어내요.", tag: "아케이드", image: "./assets/arcade-20260908/bubble.webp" },
  { value: "tower_race", title: "타워 레이스", description: "정답 블록을 쌓고 무너지기 전에 정상에 도전해요.", tag: "레이스", image: "./assets/arcade-20260908/tower.webp" },
  { value: "rangers_siege", title: "Grammar Rangers", description: "부대를 배치하고 웨이브마다 요새를 지켜요.", tag: "수성전", image: "./assets/arcade-20260908/rangers.webp" },
  { value: "whack_race", title: "문법 두더지", description: "정답 표적을 빠르게 잡아 콤보를 이어가요.", tag: "스피드", image: "./assets/arcade-20260908/whack.webp" },
  { value: "sentence_blast", title: "Sentence Blast", description: "블록 배치와 문법 폭파로 막힌 줄을 구해요.", tag: "블록", image: "./assets/arcade-20260908/blast.webp" },
];

const RETIRED_GAME_MODES = [
  { value: "retired_slot_1" },
  { value: "retired_slot_2" },
];

const CLASSROOM_GAME_MODES = new Set(["boss_battle", "bubble_battle", "tower_race", "rangers_siege", "whack_race", "sentence_blast"]);
let classroomHost = null;
let kartFrame = null;
let displayedResultIdentity = "";
let kartMovePending = false;

const app = document.querySelector("#app");
const statusRegion = document.querySelector("#status");
const connectionBadge = document.querySelector("#connection-badge");
const initialParams = new URLSearchParams(location.search);
const initialTeacherIntent = initialParams.get("teacher") === "1";
const initialStudentIntent = initialParams.get("join") === "1";
const initialAuthError = initialParams.get("auth_error") || "";
const initialTeacherDraft = loadTeacherDraft();

const state = {
  view: "role",
  role: null,
  roomCode: sanitizeCode(initialParams.get("room") || ""),
  joinNickname: "",
  room: null,
  roomConfig: null,
  report: null,
  playerId: null,
  resumeToken: null,
  socket: null,
  busy: false,
  chosenAnswer: null,
  pendingQuestionKey: null,
  feedback: null,
  connectionState: "idle",
  teacherLoginRequired: false,
  teacherSession: null,
  teacherAuthLoading: false,
  teacherAuthError: false,
  teacherSetupDraft: initialTeacherDraft,
  teacherSetupStep: GAME_MODES.some((game) => game.value === initialTeacherDraft?.mode) ? 2 : 1,
  selectedGameMode: GAME_MODES.some((game) => game.value === initialTeacherDraft?.mode) ? initialTeacherDraft.mode : "",
  unitSearch: "",
  clockTimer: null,
  renderedQuestionKey: null,
  typedAnswerDraft: null,
  needsQuestionFocus: false,
  localSet: initialTeacherDraft?.customSet || (initialParams.get("set") === "local" ? loadLocalSet() : null),
  treasureBusy: false,
  treasureEvent: null,
  treasureEventOpen: true,
  treasureEventSnapshotReady: false,
  treasureEventId: "",
  treasureSoundedIds: new Set(),
  mazeBusy: false,
  spaceBusy: false,
  escapeBusy: false,
  escapeAction: null,
  escapeCode: "",
  escapeQuestionOpen: true,
  escapePuzzleDraft: null,
  escapeAmbientBlocked: false,
};

document.addEventListener("visibilitychange", () => {
  if (document.hidden) gameAudio.stopMusic();
  else if (roomMode() === "space_raiders" && roomStatus() === "playing" && gameAudio.musicReady()) gameAudio.startMusic();
});

function isLoopback() {
  return ["localhost", "127.0.0.1", "::1"].includes(location.hostname);
}

function loadTeacherDraft() {
  try {
    const draft = JSON.parse(sessionStorage.getItem(TEACHER_SETUP_KEY) || "null");
    return draft && typeof draft === "object" ? draft : null;
  } catch {
    return null;
  }
}

function clearTeacherDraft() {
  state.teacherSetupDraft = null;
  sessionStorage.removeItem(TEACHER_SETUP_KEY);
}

function oauthErrorMessage(code) {
  return ({
    access_denied: "Google 로그인이 취소되었어요. 다시 시도해 주세요.",
    oauth_denied: "Google 로그인이 취소되었어요. 다시 시도해 주세요.",
    oauth_failed: "Google 로그인을 완료하지 못했어요. 다시 시도해 주세요.",
    oauth_expired: "로그인 확인 시간이 지났어요. 다시 시도해 주세요.",
    oauth_state_invalid: "로그인 확인을 다시 시작해 주세요.",
    teacher_not_allowed: "이 Google 계정은 교사 계정으로 등록되어 있지 않아요.",
    teacher_banned: "이 교사 계정은 이용이 제한되어 있어요. 관리자에게 문의해 주세요.",
  })[String(code || "").toLowerCase()] || "Google 로그인을 완료하지 못했어요. 다시 시도해 주세요.";
}

function removeAuthQuery() {
  const url = new URL(location.href);
  url.searchParams.delete("teacher");
  url.searchParams.delete("auth_error");
  history.replaceState({}, "", url);
}

function teacherReturnTo() {
  const url = new URL(location.href);
  url.searchParams.set("teacher", "1");
  url.searchParams.delete("auth_error");
  return `${url.pathname}${url.search}`;
}

function loadLocalSet() {
  try {
    const set = JSON.parse(localStorage.getItem(LOCAL_SET_KEY) || "null");
    if (!set || !Array.isArray(set.questions) || set.questions.length < 5) return null;
    return {
      id: String(set.id || "local"),
      title: String(set.title || "내 퀴즈 세트").trim().slice(0, 80),
      questions: set.questions.slice(0, 30),
    };
  } catch {
    return null;
  }
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function sanitizeCode(value) {
  return String(value || "").replace(/\D/g, "").slice(0, 6);
}

function safeImageUrl(value) {
  if (!value) return "";
  if (/^data:image\/(?:png|jpe?g|webp);base64,[a-z0-9+/=]+$/i.test(value) && value.length <= 400_000) {
    return value;
  }
  try {
    const url = new URL(value, location.href);
    return ["http:", "https:"].includes(url.protocol) ? escapeHtml(url.href) : "";
  } catch {
    return "";
  }
}

function setStatus(message = "", tone = "") {
  statusRegion.textContent = message;
  statusRegion.dataset.tone = tone;
}

function clearStaleStudentPlayStatus() {
  if (!statusRegion || state.role !== "student" || roomStatus() !== "playing") return;
  const message = statusRegion.textContent || "";
  if (["참가 완료", "게임 진행 중", "게임방에 다시 연결"].some((prefix) => message.startsWith(prefix))) setStatus();
}

function setConnection(name) {
  const labels = {
    idle: "준비",
    connecting: "연결 중",
    connected: "연결됨",
    reconnecting: "재연결 중",
    error: "연결 확인",
    exhausted: "연결 끊김",
    rejected: "재접속 만료",
    closed: "종료",
  };
  connectionBadge.dataset.state = name;
  connectionBadge.textContent = labels[name] || "연결 확인";
  state.connectionState = name;
  if (kartFrame?.contentWindow) kartFrame.contentWindow.postMessage({ type: "grammar-kart-connection", connected: name === "connected" }, kartSiteOrigin());
}

function parseRoom(payload) {
  return payload?.state || payload?.room || payload || null;
}

function applyRoom(payload) {
  const room = parseRoom(payload);
  if (!room) return null;
  const metadata = state.roomConfig || {};
  return {
    ...metadata,
    ...room,
    grade: room.grade || metadata.grade,
    unitKey: room.unitKey || room.unit_key || metadata.unitKey,
    durationSeconds: Number(room.durationSeconds ?? room.duration_seconds ?? metadata.durationSeconds ?? 0),
    questionCount: Number(room.questionCount ?? room.question_count ?? metadata.questionCount ?? 0),
    allowLateJoin: room.allowLateJoin ?? room.allow_late_join ?? metadata.allowLateJoin ?? true,
    shuffleQuestions: room.shuffleQuestions ?? room.shuffle_questions ?? metadata.shuffleQuestions ?? true,
    mode: room.mode || metadata.mode || "score_race",
    setTitle: room.setTitle || room.set_title || metadata.setTitle || "",
    playStyle: room.playStyle || room.play_style || metadata.playStyle || "individual",
    teamCount: Number(room.teamCount ?? room.team_count ?? metadata.teamCount ?? 0),
  };
}

const TREASURE_EVENT_LABELS = Object.freeze({
  safe_bonus: "안전 금고",
  loot: "보물 약탈",
  share: "팀 보물 나눔",
  trap: "함정",
  double: "2배 보너스",
  triple: "3배 보너스",
  donate: "보물 기부",
  gift: "랜덤 선물",
  angel: "천사 보너스",
  global_bomb: "전체 폭탄",
  mystery: "행운 상자",
});

function normalizeTreasureEvent(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = String(raw.id || "").trim();
  if (!id) return null;
  const numberOrNull = (value) => value === null || value === undefined || value === ""
    ? null
    : Number.isFinite(Number(value)) ? Number(value) : null;
  const affectedRaw = raw.affectedPlayers ?? raw.affected_players;
  const affectedPlayers = Array.isArray(affectedRaw) ? affectedRaw.map((player) => ({
    playerId: String(player?.playerId ?? player?.player_id ?? ""),
    nickname: String(player?.nickname ?? player?.name ?? "학생"),
    scoreBefore: numberOrNull(player?.scoreBefore ?? player?.score_before),
    scoreAfter: numberOrNull(player?.scoreAfter ?? player?.score_after),
    unbankedBefore: numberOrNull(player?.unbankedBefore ?? player?.unbanked_before),
    unbankedAfter: numberOrNull(player?.unbankedAfter ?? player?.unbanked_after),
  })) : [];
  return {
    id,
    kind: String(raw.kind || "safe_bonus"),
    title: String(raw.title || TREASURE_EVENT_LABELS[raw.kind] || "최근 금고 효과"),
    description: String(raw.description || "서버가 금고 결과를 확정했어요."),
    actorNickname: String(raw.actorNickname ?? raw.actor_nickname ?? "학생"),
    affectedPlayers,
    createdAt: Number(raw.createdAt ?? raw.created_at ?? 0) || 0,
  };
}

function treasureSnapshotEvent(room) {
  return normalizeTreasureEvent(room?.lastTreasureEvent ?? room?.last_treasure_event);
}

function playTreasureEventAudio(event) {
  playTreasureEffect(event.kind, {
    unlock: gameAudio.unlock,
    getContext: gameAudio.context,
    isMuted: gameAudio.muted,
  }).catch(() => {});
}

function syncTreasureSnapshot(room, { play = false } = {}) {
  const event = treasureSnapshotEvent(room);
  if (!state.treasureEventSnapshotReady) {
    state.treasureEventSnapshotReady = true;
    if (event) {
      state.treasureEvent = event;
      state.treasureEventId = event.id;
    }
    return;
  }
  if (!event) return;
  if (event.id === state.treasureEventId) {
    state.treasureEvent = event;
    return;
  }
  state.treasureEvent = event;
  state.treasureEventId = event.id;
  state.treasureEventOpen = true;
  if (play && !state.treasureSoundedIds.has(event.id)) {
    state.treasureSoundedIds.add(event.id);
    playTreasureEventAudio(event);
  }
}

function syncTreasureResultEvent(raw, { play = true } = {}) {
  const event = normalizeTreasureEvent(raw);
  if (!event) return null;
  state.treasureEventSnapshotReady = true;
  if (event.id === state.treasureEventId) {
    state.treasureEvent = event;
    return event;
  }
  state.treasureEvent = event;
  state.treasureEventId = event.id;
  state.treasureEventOpen = true;
  if (play && !state.treasureSoundedIds.has(event.id)) {
    state.treasureSoundedIds.add(event.id);
    playTreasureEventAudio(event);
  }
  return event;
}

function legacyTreasureEvent(result) {
  const strategy = String(result?.strategy || "");
  const kind = String(result?.kind || (strategy === "dive" ? "safe_bonus" : "safe_bonus"));
  const amount = Number(result?.amount || 0).toLocaleString();
  const title = TREASURE_EVENT_LABELS[kind] || TREASURE_EVENT_LABELS.safe_bonus;
  return normalizeTreasureEvent({
    id: `legacy:${result?.choiceId || strategy || kind}:${result?.score ?? ""}:${result?.amount ?? ""}`,
    kind,
    title,
    description: result?.targetNickname ? `${result.targetNickname}에게 적용된 이전 결과 형식이에요.` : `서버 결과 +${amount}점이 반영됐어요.`,
    actorNickname: playerName(currentPlayer()),
    affectedPlayers: [],
    createdAt: Date.now(),
  });
}

function resetTreasureEventState() {
  state.treasureEvent = null;
  state.treasureEventOpen = true;
  state.treasureEventSnapshotReady = false;
  state.treasureEventId = "";
  state.treasureSoundedIds = new Set();
}

function setRoomFromPayload(payload, options = {}) {
  const room = applyRoom(payload);
  if (room) syncTreasureSnapshot(room, options);
  return room;
}

function roomStatus(room = state.room) {
  const value = room?.status || room?.phase || "waiting";
  if (["active", "started", "playing", "in_progress"].includes(value)) return "playing";
  if (["finished", "ended", "complete"].includes(value)) return "finished";
  return "waiting";
}

function roomPlayers(room = state.room) {
  const values = room?.leaderboard || room?.players || room?.participants || [];
  return Array.isArray(values) ? values : [];
}

function playerId(player) {
  return player?.id || player?.playerId || player?.player_id || "";
}

function playerName(player) {
  return player?.nickname || player?.name || "학생";
}

function playerScore(player) {
  return Number(player?.score || 0);
}

function playerEnergy(player) {
  return Number(player?.spaceEnergy ?? player?.space_energy ?? player?.space?.energy ?? 0);
}

function playerCorrect(player) {
  return Number(player?.correctCount ?? player?.correct_count ?? player?.correct ?? 0);
}

function playerAnswered(player) {
  return Number(player?.answeredCount ?? player?.answered_count ?? player?.answered ?? player?.totalAnswered ?? 0);
}

function playerAccuracy(player) {
  if (Number.isFinite(Number(player?.accuracy))) {
    const value = Number(player.accuracy);
    return value <= 1 ? Math.round(value * 100) : Math.round(value);
  }
  const answered = playerAnswered(player);
  return answered ? Math.round((playerCorrect(player) / answered) * 100) : 0;
}

function playerAverageMs(player) {
  return Math.round(Number(player?.avgResponseMs ?? player?.averageResponseMs ?? player?.averageResponseTimeMs ?? player?.average_response_time_ms ?? 0));
}

function currentPlayer(room = state.room) {
  return room?.self || room?.me || roomPlayers(room).find((player) => player?.isSelf || playerId(player) === state.playerId) || null;
}

function sortedPlayers(room = state.room) {
  const players = [...roomPlayers(room)];
  if (players.every((player) => Number(player?.rank) > 0)) return players.sort((a, b) => Number(a.rank) - Number(b.rank));
  return players.sort((a, b) => {
    if (roomMode(room) === "grammar_kart") {
      const first = a.kart || {}, second = b.kart || {};
      if (first.finishedAt && second.finishedAt) return first.finishedAt - second.finishedAt;
      if (first.finishedAt) return -1;
      if (second.finishedAt) return 1;
      if (Number(first.distance) !== Number(second.distance)) return Number(second.distance || 0) - Number(first.distance || 0);
    }
    if (roomMode(room) === "space_raiders" && playerEnergy(b) !== playerEnergy(a)) return playerEnergy(b) - playerEnergy(a);
    if (playerScore(b) !== playerScore(a)) return playerScore(b) - playerScore(a);
    if (playerAccuracy(b) !== playerAccuracy(a)) return playerAccuracy(b) - playerAccuracy(a);
    if (playerCorrect(b) !== playerCorrect(a)) return playerCorrect(b) - playerCorrect(a);
    return playerAverageMs(a) - playerAverageMs(b);
  });
}

function sortedEscapePlayers(players = roomPlayers()) {
  const values = [...players];
  if (values.some((player) => Number(player?.rank) > 0)) {
    return values.sort((a, b) => (Number(a?.rank) || Number.MAX_SAFE_INTEGER) - (Number(b?.rank) || Number.MAX_SAFE_INTEGER));
  }
  return values.sort((a, b) => {
    const first = escapeRecord(a);
    const second = escapeRecord(b);
    const firstEscaped = Boolean(first.escapedAt);
    const secondEscaped = Boolean(second.escapedAt);
    if (firstEscaped !== secondEscaped) return firstEscaped ? -1 : 1;
    if (firstEscaped && Number(first.escapedAt) !== Number(second.escapedAt)) return Number(first.escapedAt) - Number(second.escapedAt);
    if (Number(first.roomsCleared || 0) !== Number(second.roomsCleared || 0)) return Number(second.roomsCleared || 0) - Number(first.roomsCleared || 0);
    if (Number(first.discoveredCount || 0) !== Number(second.discoveredCount || 0)) return Number(second.discoveredCount || 0) - Number(first.discoveredCount || 0);
    if (playerScore(a) !== playerScore(b)) return playerScore(b) - playerScore(a);
    return playerAccuracy(b) - playerAccuracy(a);
  });
}

function sortedEscapeTeams(teams = teamLeaderboard()) {
  const values = [...teams];
  if (values.some((team) => Number(team?.rank) > 0)) {
    return values.sort((a, b) => (Number(a?.rank) || Number.MAX_SAFE_INTEGER) - (Number(b?.rank) || Number.MAX_SAFE_INTEGER));
  }
  return sortedEscapePlayers(values);
}

function playerRank(player, room = state.room) {
  if (Number(player?.rank) > 0) return Number(player.rank);
  const index = sortedPlayers(room).findIndex((item) => playerId(item) === playerId(player));
  return index >= 0 ? index + 1 : 0;
}

function spaceRivalStrip(players = sortedPlayers()) {
  if (players.length < 2) return "";
  const visible = players.slice(0, 3);
  return `<div class="space-rival-strip" aria-label="실시간 상위 순위">${visible.map((player, index) => {
    const me = playerId(player) === state.playerId || player?.isSelf;
    return `<span class="space-rival-chip ${me ? "me" : ""}"><strong>${Number(player.rank) || index + 1}위</strong> ${escapeHtml(playerName(player))} · ${playerEnergy(player).toLocaleString()}⚡</span>`;
  }).join("")}${players.length > visible.length ? `<span class="space-rival-chip">+${players.length - visible.length}명</span>` : ""}</div>`;
}

function currentQuestion(room = state.room) {
  return room?.self?.currentQuestion || room?.self?.current_question || room?.currentQuestion || room?.question || room?.current_question || null;
}

function questionId(question) {
  return question?.id || question?.questionId || "";
}

function questionOccurrenceIndex(question = currentQuestion(), player = currentPlayer()) {
  const value = Number(
    question?.occurrenceIndex ?? question?.occurrence_index ?? player?.answeredCount ?? player?.answered_count ?? 0,
  );
  return Number.isInteger(value) && value >= 0 ? value : null;
}

function questionOccurrenceKey(question = currentQuestion(), player = currentPlayer()) {
  const id = questionId(question);
  const index = questionOccurrenceIndex(question, player);
  return id && index !== null ? `${index}:${id}` : "";
}

function getProgress(room = state.room) {
  const question = currentQuestion(room);
  const current = Number(
    question?.index ?? room?.currentQuestionIndex ?? room?.progress?.current ?? currentPlayer(room)?.answeredCount ?? 0,
  );
  const total = Number(question?.total ?? room?.questionCount ?? room?.progress?.total ?? 0);
  return { current: Math.max(0, current), total: Math.max(0, total) };
}

function selectedUnitLabel(room = state.room) {
  const customTitle = room?.setTitle || room?.set_title || state.roomConfig?.setTitle;
  if (customTitle) return customTitle;
  const grade = room?.grade || room?.room?.grade || state.roomConfig?.grade || "g1";
  const unitKey = room?.unitKey || room?.unit_key || room?.unit || room?.room?.unit_key || state.roomConfig?.unitKey || "";
  return UNIT_OPTIONS[grade]?.find(([key]) => key === unitKey)?.[1] || room?.unitLabel || unitKey || "문법 종합";
}

function roomMode(room = state.room) {
  return room?.mode || state.roomConfig?.mode || "score_race";
}

function isTeamMode(room = state.room) {
  return (room?.playStyle || room?.play_style || state.roomConfig?.playStyle || "individual") === "team";
}

function teamLeaderboard(room = state.room) {
  const teams = room?.teamLeaderboard || room?.team_leaderboard || [];
  return Array.isArray(teams) ? teams : [];
}

function currentTeam(room = state.room) {
  if (!isTeamMode(room)) return null;
  const self = currentPlayer(room);
  const teams = teamLeaderboard(room);
  return room?.team || teams.find((team) => team?.isSelf || (self?.teamId && team.teamId === self.teamId)) || null;
}

function soloGameUrl() {
  const mainSiteOrigin = location.hostname.endsWith("workers.dev")
    ? "https://middle-grammar.vercel.app"
    : location.origin;
  return new URL("/game/", mainSiteOrigin).href;
}

function kartSiteOrigin() {
  if (["localhost", "127.0.0.1"].includes(location.hostname) && location.port === "8787") return "http://127.0.0.1:8766";
  return location.hostname.endsWith("vercel.app") ? location.origin : "https://middle-grammar.vercel.app";
}

function kartAssetUrl(file) { return new URL(`/grammar-kart/${file}`, kartSiteOrigin()).href; }

function paintKartJoinPreview() {
  const canvas = document.querySelector("#kart-join-preview");
  if (!canvas || canvas.closest("[hidden]")) return;
  const ctx = canvas.getContext("2d");
  let image = kartJoinImages.get(kartJoinDesign);
  if (!image) {
    image = new Image(); image.decoding = "async";
    image.onload = paintKartJoinPreview;
    image.src = kartAssetUrl(`assets/art/kart-rear-${kartJoinDesign}.webp`);
    kartJoinImages.set(kartJoinDesign, image);
  }
  if (!image.complete || !image.naturalWidth) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = "source-atop"; ctx.globalAlpha = .68;
  ctx.fillStyle = kartPaint[kartJoinColor]; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
}

async function previewKartJoin(code) {
  const sequence = ++kartJoinLookupSeq;
  const field = document.querySelector("#kart-join-choice");
  if (!field) return;
  field.hidden = true; kartJoinMode = "";
  if (code.length !== 6) return;
  try {
    const room = await roomApi.getRoomState(code);
    if (sequence !== kartJoinLookupSeq || document.querySelector("#room-code")?.value !== code) return;
    kartJoinMode = room?.mode || room?.state?.mode || "";
    field.hidden = kartJoinMode !== "grammar_kart";
    if (!field.hidden) paintKartJoinPreview();
  } catch { /* The join action shows the room error. */ }
}

function teamBadgeHtml(room = state.room) {
  if (!isTeamMode(room)) return "";
  const team = currentTeam(room);
  const number = Number(team?.teamNumber || currentPlayer(room)?.teamNumber || 0);
  return `<span class="tag team-badge">🛡️ ${number ? `${number}팀` : "팀 배정 완료"}</span>`;
}

function modeLabel(mode = roomMode()) {
  return ({
    score_race: "스피드 점수전",
    treasure_heist: "금고 작전",
    maze_heist: "미궁 쟁탈전",
    grammar_escape: "야간학교 탈출",
    grammar_kart: "Grammar Grand Prix",
    boss_battle: "문법 보스전",
    bubble_battle: "버블 배틀",
    tower_race: "타워 레이스",
    rangers_siege: "Grammar Rangers",
    whack_race: "문법 두더지",
    sentence_blast: "Sentence Blast",
    space_raiders: "우주 약탈단",
  })[mode] || "멀티 게임";
}

function formatTime(seconds) {
  const safe = Math.max(0, Number(seconds) || 0);
  const minutes = Math.floor(safe / 60);
  return `${minutes}:${String(Math.floor(safe % 60)).padStart(2, "0")}`;
}

function remainingSeconds(room = state.room) {
  const durationSeconds = Number(room?.durationSeconds ?? room?.duration_seconds ?? 0);
  const startedAt = Number(room?.startedAt ?? room?.started_at ?? 0);
  return startedAt
    ? Math.max(0, Math.min(durationSeconds, Math.ceil((startedAt + durationSeconds * 1000 - Date.now()) / 1000)))
    : durationSeconds;
}

function updateClock() {
  const timer = document.querySelector("#game-timer");
  if (timer) timer.textContent = formatTime(remainingSeconds());
  const vaultWarning = document.querySelector("[data-vault-warning]");
  if (vaultWarning) {
    const seconds = remainingSeconds();
    vaultWarning.hidden = seconds > 15 || Number(currentPlayer()?.vaultRun?.unbanked || 0) <= 0;
    vaultWarning.textContent = seconds <= 15 ? `⚠ ${seconds}초 남음 · 다음 정답 행동으로 확보하지 않으면 미확정 보물은 사라져요!` : "";
  }
  const retry = document.querySelector("[data-escape-retry]");
  if (retry) {
    const escape = escapeState();
    const seconds = escapeRetrySeconds(escape);
    retry.disabled = Number(escape?.discoveredCount || 0) !== 3 || Boolean(escape?.escapedAt)
      || seconds > 0 || state.escapeBusy || state.connectionState !== "connected";
    retry.textContent = seconds > 0 ? `${seconds}초 후 다시 시도` : state.escapeBusy ? "문을 확인하는 중…" : "문 열기";
  }
}

function ensureClock() {
  updateClock();
  if (!state.clockTimer) state.clockTimer = window.setInterval(updateClock, 1000);
}

function stopClock() {
  if (state.clockTimer) window.clearInterval(state.clockTimer);
  state.clockTimer = null;
}

function updateUrl(code) {
  const url = new URL(location.href);
  if (code) url.searchParams.set("room", code);
  else url.searchParams.delete("room");
  url.searchParams.delete("join");
  history.replaceState({}, "", url);
}

function saveStudentCredentials(player, token) {
  sessionStorage.setItem(SESSION_PLAYER_ID, player);
  sessionStorage.setItem(SESSION_RESUME_TOKEN, token);
  sessionStorage.setItem(SESSION_ROOM_CODE, state.roomCode);
}

function clearStudentCredentials() {
  sessionStorage.removeItem(SESSION_PLAYER_ID);
  sessionStorage.removeItem(SESSION_RESUME_TOKEN);
  sessionStorage.removeItem(SESSION_ROOM_CODE);
  state.playerId = null;
  state.resumeToken = null;
}

function resetConnection() {
  state.socket?.close();
  state.socket = null;
  setConnection("idle");
}

function resetToRole() {
  resetConnection();
  stopClock();
  resetTreasureEventState();
  state.role = null;
  state.view = "role";
  state.room = null;
  state.report = null;
  state.roomConfig = null;
  state.chosenAnswer = null;
  state.pendingQuestionKey = null;
  state.feedback = null;
  state.spaceBusy = false;
  state.escapeBusy = false;
  state.escapeAction = null;
  state.escapeCode = "";
  state.escapeQuestionOpen = true;
  state.escapeAmbientBlocked = false;
  setStatus();
  render();
}

function friendlyError(error) {
  if (error instanceof ApiError) {
    const byCode = {
      ROOM_STARTED: "이미 시작한 방이라 새로 들어갈 수 없어요.",
      ROOM_NOT_FOUND: "방 번호를 다시 확인해 주세요.",
      DUPLICATE_NICKNAME: "같은 이름이 있어요. 다른 닉네임을 써 주세요.",
      DUPLICATE_ANSWER: "이 문제에는 이미 답했어요.",
      INVALID_RESUME_TOKEN: "재접속 시간이 지났어요. 선생님께 알려 주세요.",
      RECONNECT_EXPIRED: "재접속 가능한 60초가 지났어요. 선생님께 알려 주세요.",
      MAZE_MOVE_BLOCKED: "그쪽은 벽이에요. 다른 방향으로 가 보세요.",
      MAZE_NO_MOVES: "이동권이 없어요. 문제를 맞혀 이동권을 얻으세요.",
      DUPLICATE_MAZE_MOVE: "이미 처리한 이동이에요. 서버 위치를 다시 확인했어요.",
      MAZE_MOVE_OUT_OF_ORDER: "이동 순서가 어긋났어요. 잠시 뒤 다시 움직여 주세요.",
      INVALID_ESCAPE_ACTION: "조사할 곳이나 암호를 다시 확인해 주세요.",
      ESCAPE_ACTION_OUT_OF_ORDER: "팀 진행이 먼저 바뀌었어요. 최신 단서를 확인해 주세요.",
      ESCAPE_NO_FOCUS: "문제를 맞혀 조사 기회를 먼저 얻어야 해요.",
      ESCAPE_LOCKED: "세 단서를 모두 찾아야 문을 열 수 있어요.",
      ESCAPE_RETRY_ACTIVE: "자물쇠가 잠시 멈췄어요. 3초 뒤에 다시 시도해 주세요.",
      ESCAPE_COMPLETE: "이미 야간학교를 탈출했어요.",
      SPACE_CHOICE_REQUIRED: "행성 결과를 먼저 확인해 주세요.",
      SPACE_NOT_AVAILABLE: "그 항로는 더 이상 사용할 수 없어요. 최신 화면을 확인해 주세요.",
      SPACE_ACTION_OUT_OF_ORDER: "우주 항로 순서가 어긋났어요. 최신 화면을 확인해 주세요.",
      DUPLICATE_SPACE_ACTION: "이미 처리한 우주 행동이에요.",
    };
    return byCode[error.code] || error.message;
  }
  return error?.message || "알 수 없는 오류가 생겼어요.";
}

function teacherAccountHtml() {
  const teacher = state.teacherSession?.teacher;
  if (!teacher?.email) return isLoopback() ? `<span class="teacher-account local">로컬 교사 테스트</span>` : "";
  const role = teacher.role === "admin" ? "관리자" : teacher.role === "teacher" ? "교사" : "";
  return `<div class="teacher-account"><span><strong>${escapeHtml(teacher.email)}</strong>${role ? `<small class="teacher-role">${role}</small>` : ""}</span>${teacher.role === "admin" ? `<a class="text-button" href="./admin.html">교사 계정 관리</a>` : ""}<button class="text-button" type="button" data-action="teacher-logout">로그아웃</button></div>`;
}

function teacherAuthGateView() {
  if (state.teacherAuthLoading) {
    return `<section class="screen teacher-auth-gate teacher-auth-neutral" aria-live="polite"><p class="entry-kicker">교사용</p><h1>교사 로그인 확인 중</h1><p>교사 권한을 확인하고 있어요.</p><button class="back-button" type="button" data-action="back-role">학생 참가 화면으로</button></section>`;
  }
  const configured = state.teacherSession?.configured;
  if (state.teacherAuthError || configured !== true) {
    const unavailable = configured === false;
    return `<section class="screen teacher-auth-gate teacher-auth-neutral" aria-labelledby="teacher-menu-title">
      <h1 id="teacher-menu-title">교사 로그인</h1>
      <p role="status">${unavailable ? "현재 서버의 교사 로그인 설정을 이용할 수 없어요." : "교사 로그인 서버에 연결하지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요."}</p>
      <button class="primary-button teacher-google-button" type="button" data-action="choose-teacher">로그인 상태 다시 확인</button>
      <button class="back-button teacher-student-link" type="button" data-action="back-role">학생 참가 화면으로</button>
    </section>`;
  }
  return `<section class="screen teacher-auth-gate teacher-auth-neutral" aria-labelledby="teacher-menu-title">
    <h1 id="teacher-menu-title">교사 메뉴</h1>
    <p>로그인하면 게임방을 만들고 문항을 수정해 내 계정에 저장할 수 있어요.</p>
    <button class="primary-button teacher-google-button" type="button" data-action="teacher-login">Google로 교사 로그인</button>
    <small class="teacher-access-note">처음 이용하는 선생님도 Google 계정으로 시작하세요.</small>
    <button class="back-button teacher-student-link" type="button" data-action="back-role">학생 참가 화면으로</button>
  </section>`;
}

function isTeacherAuthenticated() {
  return Boolean(state.teacherSession?.authenticated) || isLoopback();
}

async function loadTeacherSession({ quiet = false } = {}) {
  state.teacherAuthLoading = true;
  state.teacherAuthError = false;
  if (!quiet) render();
  try {
    state.teacherSession = await roomApi.getTeacherSession();
    state.teacherLoginRequired = !state.teacherSession?.authenticated;
    return state.teacherSession;
  } catch (error) {
    state.teacherSession = null;
    state.teacherAuthError = true;
    state.teacherLoginRequired = true;
    if (!quiet) setStatus("교사 로그인 상태를 확인하지 못했어요. 잠시 뒤 다시 시도해 주세요.", "error");
    return state.teacherSession;
  } finally {
    state.teacherAuthLoading = false;
    if (!quiet) render();
  }
}

function handleTeacherAuthError(error) {
  if (!(error instanceof ApiError) || ![401, 403].includes(error.status)) return false;
  resetConnection();
  stopClock();
  state.room = null;
  state.report = null;
  state.busy = false;
  state.teacherSession = { authenticated: false, configured: state.teacherSession?.configured !== false };
  state.teacherLoginRequired = true;
  setStatus(error.code === "TEACHER_BANNED" ? "이 교사 계정은 이용이 제한되어 있어요. 관리자에게 문의해 주세요." : "교사 로그인 시간이 끝났어요. Google로 다시 로그인해 주세요.", "error");
  render();
  return true;
}

function saveTeacherDraft() {
  const form = document.querySelector("#create-form");
  if (!form) return;
  const draft = { customSet: state.localSet || null };
  new FormData(form).forEach((value, key) => {
    draft[key] = String(value);
  });
  draft.allowLateJoin = form.elements.allowLateJoin?.checked === true;
  draft.shuffleQuestions = form.elements.shuffleQuestions?.checked === true;
  draft.allowSteal = form.elements.allowSteal?.checked !== false;
  draft.allowScoreSwap = form.elements.allowScoreSwap?.checked !== false;
  state.teacherSetupDraft = draft;
  sessionStorage.setItem(TEACHER_SETUP_KEY, JSON.stringify(draft));
}

function applyTeacherDraft() {
  const draft = state.teacherSetupDraft;
  if (!draft || !document.querySelector("#create-form")) return;
  if (!state.localSet && draft.customSet) state.localSet = draft.customSet;
  const grade = String(draft.grade || "g1");
  const board = document.querySelector("#unit-board");
  if (board && UNIT_OPTIONS[grade]) board.innerHTML = unitBoardHtml(grade, String(draft.unitKey || ""), state.unitSearch);
  Object.entries(draft).forEach(([name, value]) => {
    if (name === "customSet") return;
    const inputs = app.querySelectorAll(`[name="${CSS.escape(name)}"]`);
    inputs.forEach((input) => {
      if (input.type === "checkbox") input.checked = Boolean(value);
      else if (input.type === "radio") input.checked = input.value === String(value);
      else input.value = String(value);
    });
  });
  clearTeacherDraft();
  toggleTeamSettings();
  refreshMissionSummary();
}

function connectLiveRoom() {
  resetConnection();
  if (state.room && roomStatus() === "finished") return;
  state.socket = createRoomSocket({
    getUrl: async () => {
      const protocol = location.protocol === "https:" ? "wss:" : "ws:";
      if (state.role === "teacher") {
        const url = new URL(`/api/teacher/rooms/${encodeURIComponent(state.roomCode)}/ws`, location.origin);
        url.protocol = protocol;
        if (["localhost", "127.0.0.1", "::1"].includes(location.hostname)) {
          url.searchParams.set("devTeacherEmail", "teacher@local.test");
        }
        return url.toString();
      }
      const payload = await roomApi.createSocketTicket(
        state.roomCode,
        state.playerId,
        state.resumeToken,
      );
      if (!payload.ticket) throw new ApiError("재접속 확인 정보를 받지 못했어요.", 0, "SOCKET_TICKET_FAILED");
      const url = new URL(`/api/rooms/${encodeURIComponent(state.roomCode)}/ws`, location.origin);
      url.protocol = protocol;
      url.searchParams.set("ticket", payload.ticket);
      return url.toString();
    },
    onMessage: handleSocketMessage,
    onStatus: ({ name, attempt, maxReconnects, reason }) => {
      if (state.room && roomStatus() === "finished") return;
      setConnection(name);
      classroomHost?.connectionChanged(name === "connected");
      classroomHost?.setConnectionState(name);
      if (["reconnecting", "closed", "exhausted", "rejected"].includes(name)) {
        if (escapeModeActive()) {
          state.escapeAmbientBlocked = true;
          escapeAudioInstance()?.stopAmbient?.();
        }
        state.escapeBusy = false;
        state.escapeAction = null;
      }
      if (state.role === "teacher" && name === "rejected") {
        state.room = null;
        state.report = null;
        state.busy = false;
        state.teacherSession = { authenticated: false, configured: state.teacherSession?.configured !== false };
        state.teacherLoginRequired = true;
        setStatus("교사 로그인 시간이 끝났어요. Google로 다시 로그인해 주세요.", "error");
        render();
        return;
      }
      if (name === "reconnecting") {
        setStatus(`연결을 다시 확인하고 있어요 (${attempt}/${maxReconnects}).`);
      } else if (name === "connected") {
        if (statusRegion.textContent.includes("연결")) setStatus();
      } else if (name === "exhausted") {
        setStatus("서버와 연결이 끊겼어요. 다시 연결 버튼을 눌러 주세요.", "error");
      } else if (name === "rejected") {
        setStatus(reason || "재접속 시간이 지났어요. 선생님께 알려 주세요.", "error");
      }
      if (["exhausted", "rejected"].includes(name) || (kartFrame && ["connecting", "reconnecting", "connected"].includes(name))) render();
    },
  });
}

function handleSocketMessage(message) {
  const type = message?.type;
  if (type === "hello") {
    kartMovePending = false;
    const previousEscape = escapeState();
    const room = setRoomFromPayload(message);
    if (room && room !== message) {
      syncEscapeCode(previousEscape, escapeState());
    }
    state.escapeBusy = false;
    state.escapeAction = null;
    clearStaleStudentPlayStatus();
  } else if (type === "room_state" || type === "start" || type === "classroom_question") {
    if (type === "start") kartMovePending = false;
    const previousEscape = escapeState();
    const previousQuestionKey = questionOccurrenceKey();
    state.room = setRoomFromPayload(message, { play: type === "room_state" });
    syncEscapeCode(previousEscape, escapeState());
    const nextQuestionKey = questionOccurrenceKey();
    if (type === "start" || (state.pendingQuestionKey && previousQuestionKey !== nextQuestionKey)) {
      state.pendingQuestionKey = null;
      state.chosenAnswer = null;
    }
    if (type === "classroom_question") classroomHost?.questionReleased(currentQuestion());
    if (type === "room_state" && state.role === "teacher" && state.room?.startedAt && Number(state.room.startedAt) <= Date.now() && statusRegion.textContent.includes("게임 준비")) {
      setStatus("게임 진행 중", "success");
    }
    if (type === "start") state.feedback = null;
    if (type === "start") {
      if (escapeModeActive()) state.escapeAmbientBlocked = false;
      playModeSound("start");
      if (state.role === "student") setStatus();
      else setStatus(Number(state.room?.startedAt || 0) > Date.now() ? "학생들의 게임 준비를 최대 20초 기다려요." : "게임 진행 중", "success");
    }
  } else if (type === "answer_result") {
    const result = message.result || message;
    if (message.state || message.room) state.room = setRoomFromPayload(message, { play: true });
    classroomHost?.answerResult({ ...result, score: Number(result.score ?? result.totalScore ?? playerScore(currentPlayer())) });
    const resultIndex = Number(result.occurrenceIndex ?? result.occurrence_index);
    state.feedback = {
      occurrenceKey: Number.isInteger(resultIndex) && resultIndex >= 0
        ? `${resultIndex}:${result.questionId}`
        : state.pendingQuestionKey,
      correct: Boolean(result.correct ?? result.isCorrect),
      points: Number(result.scoreGain ?? result.points ?? result.scoreDelta ?? 0),
      answer: result.answer ?? result.correctAnswer ?? "",
      selectedAnswer: state.chosenAnswer,
    };
    state.pendingQuestionKey = null;
    state.chosenAnswer = null;
    state.busy = false;
    playModeSound(state.feedback.correct ? "correct" : "wrong");
    if (roomMode() === "grammar_kart") kartFrame?.contentWindow?.postMessage({ type: "grammar-kart-answer-result", result }, kartSiteOrigin());
  } else if (type === "kart_result") {
    const previousKart = currentPlayer()?.kart || {};
    if (message.state) state.room = setRoomFromPayload(message, { play: true });
    kartMovePending = false;
    const result = message.result || {};
    const nextKart = currentPlayer()?.kart || {};
    const kind = result.action === "weapon" ?
      (Number(previousKart.missiles || 0) > Number(nextKart.missiles || 0) ? "missile" :
        Number(previousKart.shields || 0) > Number(nextKart.shields || 0) ? "shield" : previousKart.heldItem || "item")
      : Number(nextKart.hits || 0) > Number(previousKart.hits || 0) ? "hit"
      : Number(nextKart.pads || 0) > Number(previousKart.pads || 0) ? "pad"
      : Number(nextKart.stars || 0) > Number(previousKart.stars || 0) || result.action === "item" ? "star" : "";
    kartFrame?.contentWindow?.postMessage({ type: "grammar-kart-event", kind, action: result.action }, kartSiteOrigin());
  } else if (type === "treasure_result") {
    const result = message.result || message;
    const hasRoomSnapshot = Boolean(message.state || message.room);
    if (hasRoomSnapshot) state.room = setRoomFromPayload(message, { play: true });
    const explicitEvent = normalizeTreasureEvent(result.event);
    const event = explicitEvent
      ? syncTreasureResultEvent(explicitEvent, { play: true })
      : hasRoomSnapshot
        ? treasureSnapshotEvent(state.room)
        : null;
    const resolvedEvent = event || legacyTreasureEvent(result);
    if (!event) syncTreasureResultEvent(resolvedEvent, { play: true });
    const messages = {
      safe_bonus: `안전 금고! +${Number(result.amount || 0).toLocaleString()}점`,
      loot: `${result.targetNickname ? `${result.targetNickname}에게서 ` : ""}${Number(result.amount || 0).toLocaleString()}점을 가져왔어요!`,
      share: `모두에게 ${Number(result.amount || 0).toLocaleString()}점씩 나눴어요.`,
      trap: `함정! ${Number(result.amount || 0).toLocaleString()}점을 잃었어요.`,
    };
    const vaultMessages = {
      bank: `보물 ${Number(result.amount || 0).toLocaleString()}점을 안전하게 확보했어요!`,
      dive: result.kind === "trap" ? `함정! 방패가 막고 남은 미확정 보물은 ${Number(currentPlayer()?.vaultRun?.unbanked || 0).toLocaleString()}점이에요.` : `더 깊이 성공! 미확정 보물 +${Number(result.amount || 0).toLocaleString()}점`,
      raid: result.kind === "trap" ? `${result.targetNickname || "라이벌"}의 방패에 막혔어요.` : `${result.targetNickname || "라이벌"}에게서 미확정 보물 ${Number(result.amount || 0).toLocaleString()}점을 가져왔어요!`,
      switch: result.kind === "trap" ? `${result.targetNickname || "라이벌"}의 방패가 점수 교환을 막았어요.` : `${result.targetNickname || "라이벌"}와 전체 점수를 바꿨어요!`,
    };
    state.feedback = { treasureMessage: vaultMessages[result.strategy] || messages[result.kind] || resolvedEvent.description, treasureTone: result.kind === "trap" ? "wrong" : "correct" };
    state.treasureBusy = false;
    setStatus("금고 결과가 점수에 반영됐어요.", result.kind === "trap" ? "" : "success");
  } else if (type === "maze_move_result") {
    const result = message.result || message;
    if (message.state || message.room) state.room = setRoomFromPayload(message);
    const eventMessages = {
      move: "한 칸 이동했어요. 보물을 찾아 금고로 돌아오세요.",
      bank: `보물을 금고에 넣어 ${Number(result.amount || result.starDustTransferred || 0)}점을 확보했어요!`,
      steal: `${result.targetNickname || "라이벌"}의 가방에서 보물을 가져왔어요!`,
      key: "열쇠를 찾았어요! 보물 봉인을 열 수 있어요.",
      treasure: "숨겨진 보물을 발견했어요! 별가루를 획득했습니다.",
      trap: "함정 발동! 점수를 조금 잃었어요.",
      teleport: "공간 이동 장치가 작동했어요!",
      shield: "방패 획득! 다음 약탈을 막아 줍니다.",
      encounter: result.blockedByShield
        ? `${result.targetNickname || "상대"}의 방패가 약탈을 막았어요.`
        : result.blockedBySpawnProtection
          ? "상대가 시작 보호 중이라 안전하게 지나갔어요."
          : `${result.targetNickname || "상대"}에게서 별가루 ${Number(result.starDustTransferred || 0)}개를 가져왔어요!`,
    };
    state.feedback = {
      ...(state.feedback || {}),
      mazeMessage: eventMessages[result.event] || "미궁에서 한 칸 이동했어요.",
      mazeTone: result.event === "trap" ? "wrong" : "correct",
    };
    state.mazeBusy = false;
    playModeSound(result.event === "trap" ? "wrong" : result.event ? "reward" : "move");
    setStatus("서버 위치를 확인했어요.", result.event === "trap" ? "" : "success");
  } else if (type === "escape_result") {
    const previousEscape = escapeState();
    if (message.room || message.state) state.room = setRoomFromPayload(message);
    const result = message.result || {};
    const action = state.escapeAction;
    const retryActive = action === "unlock" && escapeRetrySeconds(escapeState()) > 0;
    syncEscapeCode(previousEscape, escapeState());
    state.escapeBusy = false;
    state.escapeAction = null;
    state.feedback = { ...(state.feedback || {}), escapeMessage: result.message || "조사가 반영됐어요.", escapeTone: retryActive ? "wrong" : "correct" };
    if (escapeModeActive() && escapeState()?.escapedAt && !previousEscape?.escapedAt) {
      state.escapeAmbientBlocked = true;
      playModeSound("win");
      escapeAudioInstance()?.stopAmbient?.();
    } else {
      playModeSound(retryActive ? "wrong" : action === "unlock" ? "unlock" : "clue");
    }
    setStatus(result.message || "야간학교의 단서가 갱신됐어요.", retryActive ? "error" : "success");
  } else if (type === "space_result") {
    const result = message.result || message;
    if (message.room || message.state) state.room = setRoomFromPayload(message, { play: true });
    state.spaceBusy = false;
    playModeSound({ steal: "steal", swap: "swap", shield: "shield", double: "reward", triple: "reward", angel: "angel", bomb: "bomb" }[result.kind] || "planet");
    setStatus(result.event?.message || "우주 결과가 반영됐어요.", "success");
  } else if (type === "finish") {
    state.room = setRoomFromPayload(message);
    if (state.room && !state.room.status) state.room.status = "finished";
    if (escapeModeActive()) state.escapeAmbientBlocked = true;
    if (escapeModeActive()) escapeAudioInstance()?.stopAmbient?.();
    stopClock();
    gameAudio.stopMusic();
    if (roomMode() === "space_raiders") playModeSound("win");
    setStatus("게임 종료", "success");
    if (state.role === "teacher") loadTeacherReport();
  } else if (type === "error") {
    const error = new ApiError(message.message || "게임 요청을 처리하지 못했어요.", 0, message.code || message.error);
    if (message.room || message.state) state.room = setRoomFromPayload(message);
    const inConnectedKart = state.role === "student" && roomMode() === "grammar_kart" &&
      roomStatus() === "playing" && state.connectionState === "connected" && kartFrame;
    if (inConnectedKart) setStatus();
    else setStatus(friendlyError(error), "error");
    if (message.error === "DUPLICATE_ANSWER") {
      state.pendingQuestionKey = null;
      state.chosenAnswer = null;
    }
    state.treasureBusy = false;
    state.mazeBusy = false;
    state.escapeBusy = false;
    state.escapeAction = null;
    state.spaceBusy = false;
    state.busy = false;
    if (roomMode() === "grammar_kart") {
      kartMovePending = false;
      kartFrame?.contentWindow?.postMessage({ type: "grammar-kart-error", code: error.code || message.error || message.code, message: friendlyError(error) }, kartSiteOrigin());
    }
  }
  if (state.room && roomStatus() === "finished") {
    resetConnection();
    if (statusRegion.textContent.includes("연결")) setStatus("게임 종료", "success");
  }
  render();
}

function reconnectPanel() {
  if (!state.room || roomStatus() === "finished" || !["exhausted", "rejected"].includes(state.connectionState)) return "";
  const rejected = state.connectionState === "rejected";
  return `<div class="reconnect-panel" role="alert">
    <span>${rejected ? "재접속 시간이 끝났어요. 선생님께 알려 주세요." : "연결이 끊겼어요."}</span>
    <button class="secondary-button" type="button" data-action="${rejected ? "leave-room" : "retry-connection"}">${rejected ? "나가기" : "다시 연결"}</button>
  </div>`;
}

function roleChooser() {
  return `
    <section class="screen entry-screen" aria-labelledby="welcome-title">
      <div class="entry-copy">
        <p class="entry-kicker">실시간 교실 게임 <span class="product-beta-badge" aria-label="베타 버전">β BETA</span></p>
        <h1 id="welcome-title">수업이 시작되면, <br><span>경기가 된다.</span></h1>
        <p class="lead">학생은 방 번호로 바로 참가하고, 선생님은 게임방을 만들어 수업을 시작하세요.</p>
      </div>
      <div class="entry-actions">
        <button class="entry-primary student-entry" type="button" data-action="choose-student">
          <span><small>학생</small><strong>${state.roomCode ? `방 ${escapeHtml(state.roomCode)} 참가하기` : "게임방 참가하기"}</strong></span><b aria-hidden="true">→</b>
        </button>
        <button class="entry-secondary teacher-entry" type="button" data-action="choose-teacher">
          <span><strong>교사 로그인 · 메뉴</strong><small>게임방 만들기 · 문제 편집</small></span><b aria-hidden="true">→</b>
        </button>
        <p class="teacher-access-note">처음 이용하면 교사 가입 · 기존 계정은 바로 로그인</p>
      </div>
      <a class="entry-creator-link" href="./picture-word/">사진 속 한 단어 <span aria-hidden="true">→</span></a>
      <a class="entry-creator-link" href="./creator.html">내 문제로 게임 만들기 <span aria-hidden="true">↗</span></a>
      ${state.teacherSession?.teacher?.role === "admin" ? `<a class="entry-creator-link" href="./admin.html">교사 계정 관리 →</a>` : ""}
      ${state.roomCode ? `
        <button class="reopen-room-button" type="button" data-action="reopen-teacher">
          <span>교사 화면 다시 열기</span>
          <strong>방 ${escapeHtml(state.roomCode)}</strong>
        </button>` : ""}
    </section>`;
}

function studentJoinView() {
  return `
    <section class="screen panel" aria-labelledby="join-title">
      <div class="panel-header">
        <div>
          <p class="eyebrow">STUDENT JOIN</p>
          <h1 id="join-title">게임방 들어가기</h1>
        </div>
        <button class="back-button" type="button" data-action="back-role">뒤로</button>
      </div>
      <form id="join-form" class="form-grid" autocomplete="off">
        <div class="field">
          <label for="room-code">방 번호 6자리</label>
          <input id="room-code" class="room-code-input" name="roomCode" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="123456" value="${escapeHtml(state.roomCode)}" required aria-describedby="room-help">
          <p id="room-help" class="muted">선생님 화면이나 QR 링크에서 번호를 확인하세요.</p>
        </div>
        <div class="field">
          <label for="nickname">별명</label>
          <input id="nickname" name="nickname" maxlength="20" autocomplete="off" placeholder="별명" value="${escapeHtml(state.joinNickname)}" required>
        </div>
        <fieldset class="kart-join-choice" id="kart-join-choice" ${kartJoinMode === "grammar_kart" ? "" : "hidden"}><legend>내 카트 만들기</legend><div class="kart-join-custom"><canvas id="kart-join-preview" width="180" height="180" aria-label="선택한 카트 미리보기"></canvas><div><span>디자인</span><div class="kart-join-design">${[["teal","NEON"],["red","BLAZE"],["yellow","BOLT"]].map(([id,label]) => `<button type="button" data-kart-design="${id}" aria-pressed="${kartJoinDesign === id}">${label}</button>`).join("")}</div><span>색상</span><div class="kart-join-colors">${Object.keys(kartPaint).map(id => `<button type="button" data-kart-color="${id}" aria-label="${id}" aria-pressed="${kartJoinColor === id}" style="--kart-paint:${kartPaint[id]}"></button>`).join("")}</div></div></div><p>디자인과 색상은 외형만 바뀌며 속도는 같아요.</p></fieldset>
        <button class="primary-button" type="submit" ${state.busy ? "disabled" : ""}>${state.busy ? "들어가는 중…" : "게임방 참가하기"}</button>
      </form>
      <div class="helper-box">학생은 회원가입·로그인 없이 참가해요.</div>
    </section>`;
}

function teacherSetupView() {
  if (!isTeacherAuthenticated()) return teacherAuthGateView();
  if (state.teacherSetupStep !== 2 || !state.selectedGameMode) return teacherGamePickerView();
  const customSet = state.localSet;
  const customCount = customSet?.questions?.length || 0;
  const selectedGame = GAME_MODES.find((game) => game.value === state.selectedGameMode) || GAME_MODES[0];
  const initialSetupSummary = customSet
    ? `${customSet.title} · ${customCount}문항 · ${formatTime(300)}`
    : `${unitLabel("g1", UNIT_OPTIONS.g1[0][0])} · 15문항 · ${formatTime(300)}`;
  return `
    <section class="screen teacher-setup" aria-labelledby="setup-title">
      <header class="teacher-setup-header">
        <div>
          <p class="setup-step-label">2단계 · 문제와 시간 설정</p>
          <h1 id="setup-title">문제와 시간 설정</h1>
          <p>수업에 맞는 문법 범위와 진행 방식을 고르세요.</p>
          ${teacherAccountHtml()}
        </div>
        <button class="back-button" type="button" data-action="back-role">뒤로</button>
      </header>
      <div class="selected-game-summary"><img src="${selectedGame.image}" alt="" width="160" height="96"><div><span>${escapeHtml(selectedGame.tag)}</span><strong>${escapeHtml(selectedGame.title)}</strong><small>${escapeHtml(selectedGame.description)}</small></div><button type="button" data-action="change-game">게임 바꾸기</button></div>
      <form id="create-form" class="teacher-config-form">
        <input type="hidden" name="mode" value="${escapeHtml(selectedGame.value)}">
        <div class="teacher-config-grid">
          <div class="teacher-config-main">
        ${customSet ? `
          <div class="custom-set-card">
            <div><span>내 문제 세트</span><strong>${escapeHtml(customSet.title)}</strong><small>${customCount}문항 · ${customSet.id && customSet.id !== "local" ? "계정에 저장됨" : "이 브라우저에 임시 저장됨"}</small></div>
            <a href="./creator.html${customSet.id && customSet.id !== "local" ? `?setId=${encodeURIComponent(customSet.id)}` : ""}">문항 수정</a>
          </div>
          <input type="hidden" name="grade" value="custom">
          <input type="hidden" name="unitKey" value="custom-local">
          <input type="hidden" name="questionCount" value="${customCount}">
        ` : `
          <fieldset class="setup-field grade-field">
            <legend>학년</legend>
            <div class="grade-tabs">
              <label class="grade-tab">
                <input type="radio" name="grade" value="g1" checked>
                <span>중1</span>
              </label>
              <label class="grade-tab">
                <input type="radio" name="grade" value="g2">
                <span>중2</span>
              </label>
            </div>
          </fieldset>
          <fieldset class="setup-field unit-field">
            <legend>문법 찾기</legend>
            <label class="unit-search"><span class="sr-only">문법 주제 검색</span><input id="unit-search" type="search" placeholder="예: be동사, to부정사" value="${escapeHtml(state.unitSearch)}" autocomplete="off"></label>
            <div id="unit-board" class="unit-board">${unitBoardHtml("g1", "", state.unitSearch)}</div>
          </fieldset>
          <div id="mission-summary" class="mission-summary" aria-live="polite">${missionSummaryHtml({ grade: "g1", unitKey: UNIT_OPTIONS.g1[0][0], questionCount: 15, durationSeconds: 300 })}</div>
          <a class="build-set-link" href="./creator.html"><strong>원하는 문제가 없나요?</strong><span>직접 입력하거나 파일에서 가져오기</span></a>
        `}
          </div>
          <aside class="teacher-config-controls" aria-label="게임 진행 설정">
        <fieldset class="setup-field">
          <legend>제한 시간</legend>
          <div class="choice-grid time-choices">
            ${choicePill("durationSeconds", "60", "1분")}
            ${choicePill("durationSeconds", "180", "3분")}
            ${choicePill("durationSeconds", "300", "5분", true)}
            ${choicePill("durationSeconds", "420", "7분")}
            ${choicePill("durationSeconds", "600", "10분")}
          </div>
        </fieldset>
        ${selectedGame.value === "grammar_kart" ? `<fieldset class="setup-field"><legend>레이스 랩 수</legend>
          <div class="choice-grid question-choices">${choicePill("kartLaps", "1", "1랩")}${choicePill("kartLaps", "3", "3랩", true)}${choicePill("kartLaps", "5", "5랩")}</div>
          <p class="choice-help">한 바퀴는 1.8km예요. 권장 시간은 1랩 3분, 3랩 5분, 5랩 10분이에요. 짧은 시간으로도 달릴 수 있어요.</p></fieldset>` : ""}
        ${customSet ? "" : `<fieldset class="setup-field">
          <legend>문항 수</legend>
          <div class="choice-grid question-choices">
            ${choicePill("questionCount", "10", "10문항")}
            ${choicePill("questionCount", "15", "15문항", true)}
            ${choicePill("questionCount", "20", "20문항")}
          </div>
          <p class="choice-help">제한 시간 동안 모두 풀면 처음부터 계속 나와요.</p>
        </fieldset>`}
        ${selectedGame.value === "grammar_kart" ? `<input type="hidden" name="playStyle" value="individual"><div class="helper-box">각자 카트를 조향하는 개인전입니다. 정답과 주행으로 순위가 정해져요.</div>` : `<fieldset class="setup-field play-style-field">
          <legend>플레이 스타일</legend>
          <div class="choice-grid play-style-grid">
            ${choicePill("playStyle", "individual", "개인전", true)}
            ${choicePill("playStyle", "team", "팀전")}
          </div>
          <p class="choice-help">개인전은 각자 점수로 경쟁하고, 팀전은 팀 점수를 함께 올려요.</p>
          <div id="team-count-field" class="team-count-field" hidden>
            <span class="field-label">팀 수</span>
            <div class="choice-grid team-count-grid">
              ${choicePill("teamCount", "2", "2팀")}
              ${choicePill("teamCount", "3", "3팀", true)}
              ${choicePill("teamCount", "4", "4팀")}
            </div>
          </div>
        </fieldset>`}
        <details class="setup-more">
          <summary>추가 설정</summary>
          <fieldset class="toggle-list">
          <legend class="sr-only">진행 방식</legend>
          <label class="toggle-row"><span><strong>친구 보물 약탈</strong><small>금고·미궁에서 상대 보물을 가져올 수 있어요.</small></span><input type="checkbox" name="allowSteal" role="switch" checked><span class="toggle-control" aria-hidden="true"></span></label>
          <label class="toggle-row"><span><strong>점수 스위칭</strong><small>금고에서 모은 교환권으로 상대와 점수를 바꿔요.</small></span><input type="checkbox" name="allowScoreSwap" role="switch" checked><span class="toggle-control" aria-hidden="true"></span></label>
          <label class="toggle-row">
            <span><strong>중간 입장 허용</strong><small>늦게 들어오면 남은 시간만 플레이해요.</small></span>
            <input type="checkbox" name="allowLateJoin" role="switch" checked>
            <span class="toggle-control" aria-hidden="true"></span>
          </label>
          <label class="toggle-row">
            <span><strong>문제 순서 섞기</strong><small>학생마다 문제 순서를 다르게 보여 줘요.</small></span>
            <input type="checkbox" name="shuffleQuestions" role="switch" checked>
            <span class="toggle-control" aria-hidden="true"></span>
          </label>
        </fieldset>
        </details>
          </aside>
        </div>
        <div class="teacher-setup-sticky"><div id="setup-summary" aria-live="polite">${escapeHtml(initialSetupSummary)}</div><button class="primary-button" type="submit" ${state.busy ? "disabled" : ""}>${state.busy ? "게임방 만드는 중…" : "게임방 만들기"}</button></div>
      </form>
    </section>`;
}

function teacherGamePickerView() {
  const gameCards = [...GAME_MODES, ...RETIRED_GAME_MODES];
  return `<section class="screen teacher-game-picker" aria-labelledby="game-picker-title">
    <header class="teacher-setup-header"><div><p class="setup-step-label">1단계 · 게임 선택</p><h1 id="game-picker-title">어떤 게임을 할까요?</h1><p>수업의 분위기에 맞는 방식부터 고르세요.</p><p class="game-score-rule">게임마다 승리 조건을 확인하고 시작하세요.</p>${teacherAccountHtml()}</div><button class="back-button" type="button" data-action="back-role">뒤로</button></header>
    <div class="game-cover-grid">${gameCards.map((game) => RETIRED_GAME_MODES.some(({ value }) => value === game.value) ? `<div class="game-cover game-cover-coming-soon" role="status" aria-label="NEW GAME COMING SOON"><div class="game-cover-placeholder" aria-hidden="true">✦</div><small>NEW GAME COMING SOON</small></div>` : `<button class="game-cover" type="button" data-action="select-game" data-game-mode="${game.value}"><img src="${game.image}" alt="" width="320" height="200"><span class="game-cover-tag">${escapeHtml(game.tag)}</span><strong>${escapeHtml(game.title)}</strong><small>${escapeHtml(game.description)}</small></button>`).join("")}</div>
  </section>`;
}

function choicePill(name, value, label, checked = false) {
  return `<label class="choice-pill">
    <input type="radio" name="${name}" value="${value}" ${checked ? "checked" : ""} required>
    <span>${label}</span>
  </label>`;
}

function unitBoardHtml(grade, selected = "", search = "") {
  const options = UNIT_OPTIONS[grade] || [];
  const selectedKey = options.some(([value]) => value === selected) ? selected : options[0]?.[0] || "";
  const query = search.trim().toLowerCase();
  const groups = new Map();
  options.forEach(([value, label], index) => {
    const [lesson, ...topicParts] = label.split(" · ");
    const topic = topicParts.join(" · ") || label;
    if (!groups.has(lesson)) groups.set(lesson, []);
    groups.get(lesson).push({ value, topic, index, matches: !query || `${lesson} ${topic}`.toLowerCase().includes(query) });
  });
  const hasMatch = [...groups.values()].some((topics) => topics.some(({ matches }) => matches));
  const noMatch = hasMatch ? "" : `<p class="unit-empty">일치하는 문법 주제가 없어요.</p>`;
  return `${[...groups.entries()].map(([lesson, topics]) => `<section class="lesson-group" ${topics.some(({ matches }) => matches) ? "" : "hidden"}><h3>${escapeHtml(lesson)}</h3><div>${topics.map(({ value, topic, matches }) => `<label class="unit-topic" ${matches ? "" : "hidden"}><input type="radio" name="unitKey" value="${escapeHtml(value)}" ${value === selectedKey ? "checked" : ""} required><span>${escapeHtml(topic)}</span></label>`).join("")}</div></section>`).join("")}${noMatch}`;
}

function unitLabel(grade, unitKey) {
  return UNIT_OPTIONS[grade]?.find(([key]) => key === unitKey)?.[1] || "문법 종합";
}

function missionSummaryHtml({ grade = "g1", unitKey = UNIT_OPTIONS.g1[0][0], questionCount = 15, durationSeconds = 300, custom = false, title = "" } = {}) {
  const label = custom ? title || "내 문제 세트" : unitLabel(grade, unitKey);
  const gradeLabel = grade === "g2" ? "중2" : grade === "g1" ? "중1" : "내 문제";
  return `<div class="mission-summary-copy"><span>선택한 문법</span><strong>${escapeHtml(label)}</strong></div>
    <div class="mission-summary-stats"><span><b>${escapeHtml(gradeLabel)}</b> 학년</span><span><b>${Number(questionCount) || 0}</b> 문항</span><span><b>${formatTime(durationSeconds)}</b> 제한 시간</span></div>`;
}

function roomHeader(title) {
  const room = state.room || {};
  return `
    <div class="room-topline">
      <div>
        <p class="eyebrow">ROOM ${escapeHtml(state.roomCode)}</p>
        <h1>${escapeHtml(title)}</h1>
      </div>
      <button class="back-button" type="button" data-action="leave-room">나가기</button>
    </div>
    <div class="room-meta">
      <span class="tag">${escapeHtml(room.grade === "g2" ? "중2" : room.grade === "g1" ? "중1" : "내 문제")}</span>
      <span class="tag mode-tag">${escapeHtml(modeLabel())}</span>
      <span class="tag">${escapeHtml(selectedUnitLabel(room))}</span>
      ${questionBundleTag(room)}
      <span class="tag">${formatTime(room.durationSeconds ?? room.duration_seconds ?? 0)}</span>
      ${settingTags(room)}
    </div>`;
}

function settingTags(room = state.room) {
  const lateJoin = room?.allowLateJoin ?? room?.allow_late_join ?? state.roomConfig?.allowLateJoin ?? true;
  const shuffled = room?.shuffleQuestions ?? room?.shuffle_questions ?? state.roomConfig?.shuffleQuestions ?? true;
  const playStyle = room?.playStyle || room?.play_style || state.roomConfig?.playStyle || "individual";
  const teamCount = Number(room?.teamCount ?? room?.team_count ?? state.roomConfig?.teamCount ?? 0);
  const styleLabel = playStyle === "team" ? `팀전${teamCount ? ` · ${teamCount}팀` : ""}` : "개인전";
  return `<span class="tag play-style-tag">${styleLabel}</span><span class="tag">중간 입장 ${lateJoin ? "허용" : "마감"}</span>
    <span class="tag">문제 순서 ${shuffled ? "랜덤" : "고정"}</span>`;
}

function questionBundleTag(room = state.room) {
  const count = Number(room?.questionCount ?? room?.question_count ?? state.roomConfig?.questionCount ?? 0);
  return `<span class="tag">${count || "-"}문항 반복</span>`;
}

function playerChips(players) {
  if (!players.length) return `<div class="empty-state">아직 들어온 학생이 없어요.<br>방 번호나 QR을 보여 주세요.</div>`;
  return players.map((player) => `
    <span class="player-chip"><span class="player-dot" aria-hidden="true"></span>${escapeHtml(playerName(player))}</span>`).join("");
}

function studentLobbyView() {
  const players = roomPlayers();
  return `
    <section class="screen room-shell" aria-labelledby="lobby-title">
      <article class="panel centered">
        <div class="waiting-orbit" aria-hidden="true"></div>
        <p class="eyebrow">YOU ARE IN</p>
        <h1 id="lobby-title">선생님을 기다리는 중</h1>
        <p class="room-code" aria-label="방 번호 ${escapeHtml(state.roomCode)}">${escapeHtml(state.roomCode)}</p>
        <p class="lead">참가 완료! 선생님이 시작하면 문제가 바로 나타나요.</p>
        ${CLASSROOM_GAME_MODES.has(roomMode()) ? `<p class="muted">교실 순위는 문법 정답 100점과 연속 정답 보너스로 정해져요. 게임 안의 점수와는 별도예요.</p>` : ""}
        <div class="room-meta" style="justify-content:center">
          <span class="tag live">● ${players.length || Number(state.room?.participantCount || 1)}명 참가</span>
          ${teamBadgeHtml()}
          <span class="tag">${escapeHtml(selectedUnitLabel())}</span>
          ${questionBundleTag()}
          ${settingTags()}
        </div>
      </article>
      <article class="panel">
        <div class="section-title"><h2>대기실 친구들</h2><span class="tag">${players.length}명</span></div>
        <div class="player-cloud">${playerChips(players)}</div>
        <button class="secondary-button" type="button" data-action="leave-room">방 나가기</button>
      </article>
    </section>`;
}

function teacherLobbyView() {
  const players = roomPlayers();
  return `
    <section class="screen room-shell" aria-labelledby="teacher-lobby-title">
      <article class="panel">
        ${roomHeader("학생을 초대하세요")}
        ${teacherAccountHtml()}
      </article>
      <div class="teacher-grid">
        <article class="panel">
          <p class="eyebrow">JOIN CODE</p>
          <h2 id="teacher-lobby-title">방 번호</h2>
          <p class="room-code" aria-label="방 번호 ${escapeHtml(state.roomCode)}">${escapeHtml(state.roomCode)}</p>
          <button class="secondary-button" type="button" data-action="copy-room-link">학생 입장 링크 복사</button>
          <div class="section-title"><h3>참가 학생</h3><span class="tag live">${players.length}명 준비</span></div>
          <div class="player-cloud">${playerChips(players)}</div>
          <button class="primary-button" type="button" data-action="start-room" ${state.busy || players.length === 0 ? "disabled" : ""}>${players.length === 0 ? "학생을 기다리는 중" : `${escapeHtml(modeLabel())} 시작`}</button>
        </article>
        <aside class="panel qr-wrap" aria-label="학생 참가 QR 코드">
          <img src="${escapeHtml(roomApi.qrUrl(state.roomCode))}" alt="방 ${escapeHtml(state.roomCode)} 참가 QR 코드" width="220" height="220">
          <p>카메라로 찍으면 방 번호가 자동 입력돼요.</p>
        </aside>
      </div>
    </section>`;
}

function leaderboardHtml(players, { studentView = false } = {}) {
  const all = [...players].sort((a, b) => (Number(a.rank) || 999) - (Number(b.rank) || 999));
  let visible = all;
  if (studentView && all.length > 5) {
    const meIndex = all.findIndex((player) => player?.isSelf || playerId(player) === state.playerId);
    const start = Math.max(0, Math.min(all.length - 5, meIndex - 2));
    visible = all.slice(start, start + 5);
  }
  if (!visible.length) return `<div class="empty-state">순위가 집계되면 여기에 보여요.</div>`;
  return `<ol class="leaderboard">${visible.map((player, index) => {
    const isMe = Boolean(player?.isSelf) || playerId(player) === state.playerId;
    const rank = Number(player.rank) || all.indexOf(player) + 1 || index + 1;
    return `<li class="rank-row ${isMe ? "me" : ""}">
      <span class="rank-number">${rank}</span>
      <span class="rank-name">${escapeHtml(playerName(player))}${isMe ? " (나)" : ""}</span>
      <span class="rank-score">${roomMode() === "grammar_kart" ? escapeHtml(resultMetric(player)) : roomMode() === "space_raiders" ? `${playerEnergy(player).toLocaleString()}⚡${Number(player?.spaceShield ?? player?.space_shield ?? 0) ? ` · 🛡${Number(player.spaceShield ?? player.space_shield)}` : ""}` : `${playerScore(player).toLocaleString()}점`}</span>
    </li>`;
  }).join("")}</ol>`;
}

function teamLeaderboardHtml(teams = teamLeaderboard(), { studentView = false } = {}) {
  if (!isTeamMode() || !teams.length) return "";
  return `<ol class="leaderboard team-leaderboard" aria-label="팀 순위">${teams.map((team, index) => {
    const rank = Number(team.rank) || index + 1;
    const isMe = Boolean(team.isSelf) || team.teamId === currentTeam()?.teamId;
    const number = Number(team.teamNumber) || index + 1;
    return `<li class="rank-row team-rank-row ${isMe ? "me" : ""}">
      <span class="rank-number">${rank}</span>
      <span class="rank-name"><strong>${number}팀${isMe ? " (우리 팀)" : ""}</strong><small>${Number(team.memberCount) || 0}명 참여</small></span>
      <span class="rank-score">${Number(team.score || 0).toLocaleString()}점</span>
    </li>`;
  }).join("")}</ol>`;
}

function teamSummaryHtml(room = state.room) {
  if (!isTeamMode(room)) return "";
  const team = currentTeam(room);
  if (!team) return `<div class="team-summary pending"><span>팀 배정</span><strong>선생님이 시작하면 공개돼요</strong></div>`;
  return `<div class="team-summary" aria-label="우리 팀 점수와 순위">
    <span class="team-summary-icon" aria-hidden="true">🛡️</span>
    <span><small>우리 팀</small><strong>${Number(team.teamNumber) || "-"}팀</strong></span>
    <span class="team-summary-score"><small>팀 점수</small><strong>${Number(team.score || 0).toLocaleString()}점</strong></span>
    <span class="team-summary-rank"><small>팀 순위</small><strong>${Number(team.rank) || "-"}위</strong></span>
  </div>`;
}

const ESCAPE_SYMBOLS = {
  moon: { icon: "☾", name: "달" },
  star: { icon: "✦", name: "별" },
  sun: { icon: "☀", name: "해" },
};

function escapeState(room = state.room) {
  return room?.self?.escape || currentPlayer(room)?.escape || null;
}

function escapeRetrySeconds(escape = escapeState()) {
  const retryAt = Number(escape?.retryAt || 0);
  if (!retryAt) return 0;
  const retryMs = retryAt < 1_000_000_000_000 ? retryAt * 1000 : retryAt;
  return Math.max(0, Math.ceil((retryMs - Date.now()) / 1000));
}

function escapeRecord(player, room = state.room) {
  if (player?.escape) return player.escape;
  return {
    roomsCleared: player?.escapeRoomsCleared ?? player?.escape_rooms_cleared ?? 0,
    discoveredCount: player?.escapeDiscoveredCount ?? player?.escape_discovered_count ?? 0,
    escapedAt: player?.escapeEscapedAt ?? player?.escape_escaped_at,
  };
}

function escapeTimeLabel(record, room = state.room) {
  const escapedAt = Number(record?.escapedAt || 0);
  const startedAt = Number(room?.startedAt ?? room?.started_at ?? 0);
  if (!escapedAt) return "탐색 중";
  if (startedAt && escapedAt > startedAt) return `${formatTime((escapedAt - startedAt) / 1000)} 탈출`;
  return "탈출 완료";
}

function syncEscapeCode(previousEscape, nextEscape) {
  if (!previousEscape || !nextEscape) return;
  if (Number(previousEscape.roomIndex) !== Number(nextEscape.roomIndex)
    || Number(previousEscape.roomsCleared) !== Number(nextEscape.roomsCleared)
    || (!previousEscape.escapedAt && nextEscape.escapedAt)) {
    state.escapeCode = "";
    state.escapePuzzleDraft = null;
  }
}

function escapeProgressHtml(players, { team = false } = {}) {
  if (!players.length) return `<div class="empty-state">탐색 기록을 기다리는 중이에요.</div>`;
  return `<ol class="escape-progress-list" aria-label="${team ? "팀" : "참가자"} 탈출 진행">
    ${players.map((entry, index) => {
      const record = escapeRecord(entry);
      const name = team ? `${Number(entry.teamNumber) || index + 1}팀` : playerName(entry);
      const cleared = Math.max(0, Number(record.roomsCleared || 0));
      const clues = Math.max(0, Number(record.discoveredCount || 0));
      const escaped = Boolean(record.escapedAt);
      return `<li class="escape-progress-row ${escaped ? "escaped" : ""}">
        <span class="escape-progress-mark" aria-hidden="true">${escaped ? "↗" : `${cleared + 1}`}</span>
        <span class="escape-progress-name"><strong>${escapeHtml(name)}${entry?.isSelf ? " (나)" : ""}</strong><small>${escaped ? escapeTimeLabel(record) : `${cleared}/3개 방 · 단서 ${clues}/3`}</small></span>
        <span class="escape-progress-state">${escaped ? "탈출" : "탐색"}</span>
      </li>`;
    }).join("")}
  </ol>`;
}

function questionInstruction(question) {
  const hint = String(question?.kor || question?.promptKor || "").trim();
  return hint && hint !== "직접 만든 문제" ? hint : "알맞은 답을 고르세요.";
}

function escapeQuestionHtml(question, me) {
  const progress = getProgress();
  const qId = questionId(question);
  const qKey = questionOccurrenceKey(question, me);
  const options = question?.opts || question?.options || [];
  const answered = state.pendingQuestionKey === qKey || (me?.answeredQuestionIds || []).includes(qId);
  const imageUrl = safeImageUrl(question?.imageUrl || question?.image);
  if (!state.escapeQuestionOpen) {
    return `<section class="escape-question-fold">
      <div><span>문법 문제</span><strong>조사 기회는 정답마다 1개</strong></div>
      <button type="button" class="escape-fold-button" data-action="toggle-escape-question" aria-expanded="false">문제 펼치기</button>
    </section>`;
  }
  return `<section id="escape-question" class="question-console escape-question" aria-labelledby="question-title">
    <div class="question-console-top"><span class="question-kicker">문제 ${progress.current + 1}</span><button type="button" class="escape-fold-button" data-action="toggle-escape-question" aria-expanded="true">문제 접기</button></div>
    ${imageUrl ? `<img class="question-image" src="${imageUrl}" alt="문제 참고 이미지">` : ""}
    <p class="question-kor">${escapeHtml(questionInstruction(question))}</p>
    <h1 id="question-title" class="question-eng" tabindex="-1" role="status" aria-live="polite" aria-atomic="true">${escapeHtml(question?.eng || question?.prompt || question?.text || "문제를 불러오는 중이에요.")}</h1>
    <p class="answer-prompt">정답마다 조사 기회 1개를 얻어요.</p>
    <div class="answers" aria-label="답 선택지">${options.map((option, index) => answerButtonHtml(option, answered, qKey, index)).join("")}</div>
    ${pendingAnswerHtml(qKey)}
    ${feedbackHtml(qKey)}
  </section>`;
}

function escapePlayView() {
  const me = currentPlayer() || {};
  const escape = escapeState() || {};
  const question = currentQuestion();
  const discovered = Math.max(0, Number(escape.discoveredCount || 0));
  const isEscaped = Boolean(escape.escapedAt);
  const retrySeconds = escapeRetrySeconds(escape);
  const teamMode = isTeamMode();
  const roomNumber = Math.min(3, Math.max(1, Number(escape.roomIndex || 0) + 1));
  state.escapePuzzleDraft = createEscapePuzzleDraft(escape, state.escapePuzzleDraft);
  const apparatus = isEscaped ? "" : escapeRoomExperienceHtml({
    escape,
    draft: state.escapePuzzleDraft,
    busy: state.escapeBusy,
    retrySeconds,
    connected: state.connectionState === "connected",
  });
  const completion = isEscaped
    ? '<section class="escape-complete" role="status"><span aria-hidden="true">✦</span><div><strong>야간학교를 탈출했어요</strong><p>' + escapeTimeLabel(escape) + ' · 친구들의 진행을 기다려 주세요.</p></div></section>'
    : "";
  const feedback = state.feedback?.escapeMessage
    ? '<div class="feedback ' + (state.feedback.escapeTone || "correct") + '" role="status">' + escapeHtml(state.feedback.escapeMessage) + "</div>"
    : "";
  const story = '<p class="escape-story">' + escapeHtml(escape.story || "비상등이 켜진 복도 끝에서, 잠긴 문이 조용히 기다립니다.") + "</p>";
  const meter = '<div class="escape-meter" aria-label="방 진행 ' + Number(escape.roomsCleared || 0) + ' / 3"><span style="width:' + Math.min(100, Math.max(0, Number(escape.roomsCleared || 0)) * 33.34) + '%"></span></div>';
  const status = '<div class="escape-status-strip"><span>조사 기회 <strong>' + Math.max(0, Number(escape.focus || 0)) + '</strong> / 6</span><span>단서 <strong>' + discovered + '</strong> / 3</span><span>' + (isEscaped ? (teamMode ? "팀 탈출 완료" : "탈출 완료") : (teamMode ? "우리 팀과 단서 공유 중" : "내 단서로 탈출 중")) + "</span></div>";
  const focusCta = isEscaped ? "" : '<button type="button" class="secondary-button escape-focus-button" data-action="escape-open-question">문제 풀고 조사 기회 얻기</button>';
  const howto = isEscaped ? "" : '<ol class="escape-howto" aria-label="탈출 방법"><li><b>1</b> 문제 맞히기</li><li><b>2</b> 조사하기</li><li><b>3</b> 기호 순서대로 암호</li></ol>';
  const progression = '<details class="escape-progress-inline"><summary>' + (teamMode ? "팀 탈출 진행 보기" : "참가자 진행 보기") + '</summary>' + escapeProgressHtml(teamMode ? sortedEscapeTeams() : sortedEscapePlayers(), { team: teamMode }) + '</details>';
  return '<section class="screen escape-layout" aria-labelledby="escape-title">' +
    '<article class="escape-console">' +
      '<div class="escape-topline"><div><p class="escape-kicker">NIGHT SCHOOL · ROOM ' + String(roomNumber).padStart(2, "0") + '</p><h1 id="escape-title">' + escapeHtml(escape.title || "야간학교") + '</h1>' + focusCta + '</div><button class="game-sound-toggle in-game" type="button" data-game-sound-toggle aria-pressed="false">🔊 소리</button><div class="escape-timer"><span>남은 시간</span><strong id="game-timer">' + formatTime(remainingSeconds()) + "</strong></div></div>" +
      (isEscaped ? story + meter + status : apparatus + story + meter + status + howto) +
      completion +
      feedback +
      (isEscaped ? "" : escapeQuestionHtml(question, me)) +
      progression +
    "</article>" +
  "</section>";
}

function treasureScoreDelta(before, after) {
  if (!Number.isFinite(before) || !Number.isFinite(after)) return "";
  const delta = after - before;
  return `${delta > 0 ? "+" : ""}${delta.toLocaleString()}점`;
}

function treasureEventChangeHtml(player) {
  const scoreBefore = player.scoreBefore;
  const scoreAfter = player.scoreAfter;
  const unbankedBefore = player.unbankedBefore;
  const unbankedAfter = player.unbankedAfter;
  const scoreChange = Number.isFinite(scoreBefore) && Number.isFinite(scoreAfter)
    ? `<span class="treasure-event-change treasure-event-confirmed"><strong>확정 점수</strong> ${scoreBefore.toLocaleString()} → ${scoreAfter.toLocaleString()}점 <b>(${treasureScoreDelta(scoreBefore, scoreAfter)})</b></span>`
    : "";
  const unbankedChange = Number.isFinite(unbankedBefore) && Number.isFinite(unbankedAfter)
    ? `<span class="treasure-event-change treasure-event-unconfirmed"><strong>미확정 보물</strong> ${unbankedBefore.toLocaleString()} → ${unbankedAfter.toLocaleString()}점 <b>(${treasureScoreDelta(unbankedBefore, unbankedAfter)})</b></span>`
    : "";
  return `<li class="treasure-event-player"><strong>${escapeHtml(player.nickname)}</strong>${scoreChange || unbankedChange ? `<div>${scoreChange}${unbankedChange}</div>` : `<span class="treasure-event-change treasure-event-unconfirmed">서버 기록에 상세 증감이 없어요. 최신 점수에서 확인해 주세요.</span>`}</li>`;
}

function treasureEventCardHtml() {
  if (roomMode() !== "treasure_heist" || !state.treasureEvent) return "";
  const event = state.treasureEvent;
  const affectedPlayers = Array.isArray(event.affectedPlayers) ? event.affectedPlayers.slice(0, 30) : [];
  const label = TREASURE_EVENT_LABELS[event.kind] || "금고 효과";
  const details = affectedPlayers.length
    ? `<ul class="treasure-event-players">${affectedPlayers.map(treasureEventChangeHtml).join("")}</ul>`
    : `<p class="treasure-event-unconfirmed">기존 결과 형식이에요. 상세 증감은 최신 점수에서 확인해 주세요.</p>`;
  return `<section class="treasure-event-card" data-treasure-event-id="${escapeHtml(event.id)}" aria-labelledby="treasure-event-title">
    <div class="treasure-event-head">
      <div><p class="eyebrow">최근 금고 효과 · 서버 확정</p><h2 id="treasure-event-title">${escapeHtml(event.title)}</h2></div>
      <button class="treasure-event-toggle" type="button" data-action="toggle-treasure-event" aria-controls="treasure-event-details" aria-expanded="${String(state.treasureEventOpen)}">${state.treasureEventOpen ? "기록 접기" : "최근 효과 보기"}</button>
    </div>
    <div class="treasure-event-summary"><p><strong>${escapeHtml(label)}</strong> · 행동한 사람 ${escapeHtml(event.actorNickname)}</p><p>${escapeHtml(event.description)}</p></div>
    <div id="treasure-event-details" class="treasure-event-details" ${state.treasureEventOpen ? "" : "hidden"}><p class="treasure-event-details-label">서버가 확정한 실제 변화</p>${details}<p class="treasure-event-note">확정 점수와 미확정 보물을 구분해 표시해요. 다음 선택은 새 서버 결과로 갱신됩니다.</p></div>
  </section>`;
}

function spacePlanetCards(space) {
  const planets = Array.isArray(space?.pendingPlanets) ? space.pendingPlanets : [];
  if (!planets.length) return "";
  return `<section class="space-choice-panel" aria-labelledby="space-choice-title">
    <div class="space-choice-heading"><div><p class="eyebrow">UNKNOWN SIGNAL · ${planets.length} ROUTES</p><h2 id="space-choice-title">어느 행성을 약탈할까요?</h2><p>행성의 결과는 선택하는 순간 공개됩니다.</p></div><span class="space-choice-seq">항로 ${Number(space.seq || 0) + 1}</span></div>
    <div class="space-planets">${planets.map((planet) => `<button class="space-planet planet-${escapeHtml(planet.color)}" type="button" data-action="space-planet" data-planet-id="${escapeHtml(planet.id)}" ${state.spaceBusy || state.connectionState !== "connected" ? "disabled" : ""}><span class="planet-orbit" aria-hidden="true"><span class="planet-core"></span></span><strong>${escapeHtml(planet.label)}</strong><small>${planet.strategy === "risky" ? "위험 탐사 · 2% 확률로 내 에너지 전부 소멸" : "안정 항로 · 안전 보상"}</small></button>`).join("")}</div>
  </section>`;
}

function spaceEffectPanel(space) {
  const effect = space?.effect;
  if (!effect) return "";
  const targets = Array.isArray(effect.targets) ? effect.targets : [];
  const angel = effect.kind === "angel";
  const label = angel ? "에너지를 선물할 친구" : effect.kind === "steal" ? "에너지를 빼앗을 라이벌" : "에너지를 교환할 라이벌";
  const heading = angel ? "선물 받을 친구를 고르세요" : effect.kind === "steal" ? "약탈 대상을 고르세요" : "중력 교환 대상을 고르세요";
  const description = angel ? `친구에게 보너스 +${Number(effect.amount || 80)}⚡를 보냅니다. 내 에너지는 줄지 않아요.` : effect.kind === "steal" ? `최대 ${Number(effect.amount || 60)}⚡를 가져옵니다. 방어막이 있으면 약탈을 막아요.` : "두 사람의 에너지를 통째로 맞바꿉니다.";
  return `<section class="space-effect-panel" aria-labelledby="space-effect-title"><div><p class="eyebrow">TARGET LOCK</p><h2 id="space-effect-title">${heading}</h2><p>${description}</p></div><div class="space-targets" role="list" aria-label="${escapeHtml(label)}">${targets.length ? targets.map((target) => `<button class="space-target" type="button" data-action="space-target" data-target-player-id="${escapeHtml(target.playerId)}" ${state.spaceBusy || state.connectionState !== "connected" ? "disabled" : ""}><span>${escapeHtml(target.nickname)}</span><strong>${Number(target.energy || 0).toLocaleString()}⚡</strong><small>${angel ? "선물" : effect.kind === "steal" ? (Number(target.shield || 0) ? "방어막 있음" : "약탈") : "교환"}</small></button>`).join("") : `<p class="space-empty-target">아직 선택할 친구가 없어요.</p>`}</div></section>`;
}

function spaceEventHtml(space) {
  const event = space?.lastEvent;
  if (!event) return "";
  const tone = ["steal", "swap", "shield", "double", "triple", "angel", "bomb"].includes(event.kind) ? event.kind : "energy";
  const icon = { steal: "⚔", swap: "⇄", shield: "🛡", double: "×2", triple: "×3", angel: "✦", bomb: "◉", energy: "✦" }[tone];
  return `<div class="space-event space-event-${tone}" role="status"><span class="space-event-icon" aria-hidden="true">${icon}</span><div><strong>${escapeHtml(event.title || "항로 결과")}</strong><p>${escapeHtml(event.message || "서버가 결과를 확정했어요.")}</p></div></div>`;
}

function spaceTeacherEventHtml() {
  const event = state.room?.lastSpaceEvent || state.room?.last_space_event;
  if (roomMode() !== "space_raiders" || !event) return "";
  const target = event.targetNickname ? ` · 대상 ${escapeHtml(event.targetNickname)}` : "";
  return `<section class="space-teacher-event" role="status"><p class="eyebrow">최근 항로 결과 · 서버 확정</p><strong>${escapeHtml(event.title || "항로 결과")}</strong><span>${escapeHtml(event.actorNickname || "학생")}${target} · ${escapeHtml(event.message || "")}</span></section>`;
}

function spaceRaiderPlayView() {
  const me = currentPlayer() || {};
  const space = me.space || me.space_state || { energy: 0, pendingPlanets: [] };
  const question = currentQuestion();
  const progress = getProgress();
  const qId = questionId(question);
  const qKey = questionOccurrenceKey(question, me);
  const options = question?.opts || question?.options || [];
  const answered = state.pendingQuestionKey === qKey || (me?.answeredQuestionIds || []).includes(qId);
  const questionText = question?.eng || question?.prompt || question?.text || "다음 문법 신호를 기다리는 중이에요.";
  const hasChoice = Array.isArray(space.pendingPlanets) && space.pendingPlanets.length;
  const hasEffect = Boolean(space.effect);
  const questionCard = !hasChoice && !hasEffect && question ? `<section class="space-question-card" aria-labelledby="space-question-title"><div class="space-question-meta"><span>문제 ${progress.current + 1}</span><span>${progress.current} / ${Number(state.room?.questionCount || 0) || "∞"}</span></div><p class="space-question-kor">${escapeHtml(questionInstruction(question))}</p><h2 id="space-question-title">${escapeHtml(questionText)}</h2>${isVerbFormInput(question) ? typedAnswerHtml(qKey, answered) : `<div class="answers space-answers" aria-label="답 선택지">${options.map((option, index) => answerButtonHtml(option, answered, qKey, index)).join("")}</div>`}${pendingAnswerHtml(qKey)}${feedbackHtml(qKey)}</section>` : "";
  return `<section class="screen space-raiders-screen" data-mode="space_raiders" aria-labelledby="space-title"><header class="space-hud"><div class="space-hud-brand"><span class="space-brand-orbit" aria-hidden="true">✦</span><div><p>CLASSROOM SPACE ARCADE</p><strong id="space-title">우주 약탈단</strong></div></div><div class="space-hud-stat"><span>내 에너지</span><strong>${playerEnergy(me).toLocaleString()}<em>⚡</em></strong></div><div class="space-hud-stat"><span>방어막</span><strong>${Number(space.shield || 0)}<em>🛡</em></strong></div><div class="space-hud-stat"><span>연속 탐사</span><strong>${Number(space.explorationStreak || 0)}<em>/3</em></strong></div><div class="space-hud-stat"><span>현재 순위</span><strong>${playerRank(me) || "-"}<em>위</em></strong></div><div class="space-hud-stat space-hud-time"><span>남은 시간</span><strong id="game-timer">${formatTime(remainingSeconds())}</strong></div><button class="game-sound-toggle in-game" type="button" data-game-sound-toggle aria-pressed="false">🔊 소리</button><button class="space-music-toggle" type="button" data-space-music-toggle aria-pressed="false">🎵 음악</button></header><div class="space-hero"><div class="space-hero-copy"><p class="eyebrow">CAPTAIN ${escapeHtml(playerName(me))}</p><h1>정답으로 항로를 열고<br><span>친구의 에너지를 노려요.</span></h1><p>문법 문제를 맞히면 미지의 행성 3곳 중 하나가 열립니다. 결과를 공개하고 라이벌의 균형을 흔드세요.</p>${spaceRivalStrip()}</div><img class="space-ship-art" src="./assets/space-raiders/space-raiders-ship.png" alt="주황색 우주 정찰선" width="640" height="512"><div class="space-orbit-rings" aria-hidden="true"><i></i><i></i><i></i></div></div><main class="space-stage">${spaceEventHtml(space)}${spacePlanetCards(space)}${spaceEffectPanel(space)}${questionCard}${!questionCard && !hasChoice && !hasEffect ? `<div class="space-waiting" role="status">다음 문법 신호를 준비하고 있어요…</div>` : ""}<details class="space-ranking"><summary>LIVE 순위 · 내 주변 보기</summary><div class="space-ranking-body"><p>에너지는 서버가 확정한 실제 잔량입니다.</p>${leaderboardHtml(sortedPlayers(), { studentView: true })}</div></details></main></section>`;
}

function studentPlayView() {
  if (roomMode() === "space_raiders") return spaceRaiderPlayView();
  if (roomMode() === "grammar_escape") return escapePlayView();
  const question = currentQuestion();
  const me = currentPlayer() || {};
  const treasureChoices = me?.treasureChoices || me?.treasure_choices || [];
  const progress = getProgress();
  const qId = questionId(question);
  const qKey = questionOccurrenceKey(question, me);
  const options = question?.opts || question?.options || [];
  const answered = state.pendingQuestionKey === qKey || (me?.answeredQuestionIds || []).includes(qId);
  const imageUrl = safeImageUrl(question?.imageUrl || question?.image);
  const maze = roomMode() === "maze_heist" ? me?.maze : null;
  const teamMode = isTeamMode();
  const mainHeadingId = roomMode() === "treasure_heist" && treasureChoices.length ? "treasure-title" : "question-title";
  const rank = teamMode ? Number(currentTeam()?.rank) || "-" : playerRank(me) || "-";
  const questionCount = Number(state.room?.questionCount ?? state.room?.question_count ?? state.roomConfig?.questionCount ?? 0) || "-";
  const questionText = question?.eng || question?.prompt || question?.text || "문제를 불러오는 중이에요.";
  const longQuestionClass = questionText.length > 80 ? " long-question" : "";
  return `
    <section class="screen student-play arena-game" data-mode="${escapeHtml(roomMode())}" aria-labelledby="${mainHeadingId}">
      <header class="arena-scoreboard" aria-label="내 게임 현황">
        <div class="arena-scoreboard-brand" aria-hidden="true"><strong>문법 아케이드</strong></div>
        <button class="game-sound-toggle in-game" type="button" data-game-sound-toggle aria-pressed="false">🔊 소리</button>
        <div class="arena-scoreboard-items">
          <div class="arena-score-item arena-player"><span>이름</span><strong>${escapeHtml(playerName(me))}</strong></div>
          <div class="arena-score-item"><span>점수</span><strong>${playerScore(me).toLocaleString()}점</strong></div>
          <div class="arena-score-item"><span>${teamMode ? "우리 팀 순위" : "현재 순위"}</span><strong>${rank}위</strong></div>
          <div class="arena-score-item arena-time"><span>남은 시간</span><strong id="game-timer">${formatTime(remainingSeconds())}</strong></div>
        </div>
      </header>
      <article class="arena-floor">
        ${roomMode() === "treasure_heist" ? treasureEventCardHtml() : roomMode() === "space_raiders" ? spaceTeacherEventHtml() : ""}
        ${teamMode ? teamSummaryHtml() : ""}
        ${roomMode() === "treasure_heist" && treasureChoices.length ? treasureChoiceView(treasureChoices) : question ? `
          <div class="question-console arena-question-console">
            <div class="arena-projection">
              <div class="question-console-top">
                <span class="question-kicker">문제 ${progress.current + 1}</span>
                <span class="arena-mode-meta">푼 문제 ${progress.current} · ${questionCount}문항 · ${teamMode ? "팀전" : "개인전"}</span>
              </div>
              ${imageUrl ? `<img class="question-image" src="${imageUrl}" alt="문제 참고 이미지">` : ""}
              <p class="question-kor">${escapeHtml(questionInstruction(question))}</p>
              <h1 id="question-title" class="question-eng${longQuestionClass}" tabindex="-1" role="status" aria-live="polite" aria-atomic="true">${escapeHtml(questionText)}</h1>
            </div>
            ${isVerbFormInput(question) ? typedAnswerHtml(qKey, answered) : `<div class="answers arena-answers" data-option-count="${options.length}" aria-label="답 선택지">${options.map((option, index) => answerButtonHtml(option, answered, qKey, index)).join("")}</div>`}
            <div class="arena-answer-status">${pendingAnswerHtml(qKey)}${feedbackHtml(qKey)}</div>
          </div>
        ` : `
          <div class="arena-projection arena-loading" id="question-title">다음 문제를 준비하고 있어요…</div>
        `}
        ${maze ? mazeView(maze) : ""}
        <details class="arena-ranking">
          <summary>${teamMode ? `우리 팀 ${rank}위` : `현재 ${rank}위`} · 내 주변 순위 보기</summary>
          <div class="arena-ranking-panel">
            ${teamMode ? `<div class="section-title"><h2>팀 순위</h2><span class="tag live">LIVE</span></div>${teamLeaderboardHtml()}<div class="leaderboard-divider" aria-hidden="true"></div>` : ""}
            <div class="section-title"><h2>개인 순위 · 내 주변</h2><span class="tag live">LIVE</span></div>
            <p class="muted">개인 점수만 보여요. 다른 친구의 정답률은 공개하지 않아요.</p>
            ${leaderboardHtml(sortedPlayers(), { studentView: true })}
          </div>
        </details>
      </article>
    </section>`;
}

function classroomDeadlineAt(room = state.room) {
  const question = currentQuestion(room);
  const direct = Number(room?.deadlineAt ?? room?.deadline_at ?? question?.deadlineAt ?? question?.deadline_at ?? 0);
  if (direct) return direct;
  const startedAt = Number(room?.startedAt ?? room?.started_at ?? 0);
  const durationSeconds = Number(room?.durationSeconds ?? room?.duration_seconds ?? 0);
  return startedAt ? startedAt + durationSeconds * 1000 : Date.now() + durationSeconds * 1000;
}

function submitClassroomAnswer(question, answer, { reconcile = false } = {}) {
  const occurrenceKey = `${question.occurrenceIndex}:${question.id}`;
  if ((!reconcile && state.pendingQuestionKey) || (reconcile && state.pendingQuestionKey !== occurrenceKey) || state.connectionState !== "connected") throw new Error("게임 서버에 다시 연결 중이에요.");
  state.pendingQuestionKey = occurrenceKey;
  state.chosenAnswer = answer;
  try {
    state.socket?.send({ type: "answer", questionId: question.id, occurrenceIndex: question.occurrenceIndex, answer, timedOut: answer === "" });
  } catch (error) {
    state.pendingQuestionKey = null;
    state.chosenAnswer = null;
    throw error;
  }
}

function renderClassroomGame() {
  const mode = roomMode();
  if (!classroomHost || classroomHost.mode !== mode) {
    classroomHost?.destroy();
    classroomHost = new ClassroomHost({
      mount: app, mode, submitAnswer: submitClassroomAnswer, retryConnection, leaveRoom,
      sessionKey: `${state.roomCode}:${state.playerId}:${mode}`,
      prepare: () => state.socket.send({ type: "classroom_prepare" }),
      markReady: () => state.socket.send({ type: "classroom_ready" }),
      requestQuestion: () => state.socket.send({ type: "classroom_question" }),
    });
  }
  const me = currentPlayer() || {};
  classroomHost.setConnectionState(state.connectionState);
  classroomHost.update({
    question: currentQuestion(), deadlineAt: classroomDeadlineAt(),
    startedAt: Number(state.room.startedAt || 0), status: roomStatus(),
    roomCode: state.roomCode, nickname: playerName(me),
    score: playerScore(me), rank: playerRank(me), leaderboard: sortedPlayers(),
    connected: state.connectionState === "connected", lastAnswer: me.lastAnswer || me.last_answer,
  });
}

function sendKartState() {
  if (!kartFrame?.contentWindow || !state.room) return;
  kartFrame.contentWindow.postMessage({ type: "grammar-kart-state", room: state.room }, kartSiteOrigin());
}

function renderKartStudent() {
  if (!kartFrame || !app.contains(kartFrame)) {
    app.innerHTML = `<section class="kart-student-shell"><iframe id="kart-race-frame" title="Grammar Grand Prix 교실 레이스" src="${kartAssetUrl("multi.html")}?parentOrigin=${encodeURIComponent(location.origin)}"></iframe></section>`;
    kartFrame = app.querySelector("#kart-race-frame");
    kartMovePending = false;
  }
  let notice = app.querySelector("#kart-connection-notice");
  if (!notice) {
    notice = document.createElement("div");
    notice.id = "kart-connection-notice";
    app.prepend(notice);
  }
  notice.innerHTML = reconnectPanel() || (["connecting", "reconnecting"].includes(state.connectionState) ? '<div class="reconnect-panel" role="status"><span>서버에 다시 연결하고 있어요…</span></div>' : "");
  notice.querySelector('[data-action="retry-connection"]')?.addEventListener("click", retryConnection);
  notice.querySelector('[data-action="leave-room"]')?.addEventListener("click", leaveRoom);
  sendKartState();
}

window.addEventListener("message", (event) => {
  if (event.origin !== kartSiteOrigin() || event.source !== kartFrame?.contentWindow || state.role !== "student" || roomMode() !== "grammar_kart") return;
  const message = event.data || {};
  if (message.type === "grammar-kart-ready") {
    kartFrame.contentWindow.postMessage({ type: "grammar-kart-init", room: state.room, playerId: state.playerId }, kartSiteOrigin());
    kartFrame.contentWindow.postMessage({ type: "grammar-kart-connection", connected: state.connectionState === "connected" }, kartSiteOrigin());
    kartFrame.contentWindow.postMessage({ type: "grammar-kart-mute", muted: gameAudio.muted() }, kartSiteOrigin());
    return;
  }
  if (state.connectionState !== "connected" || roomStatus() !== "playing") return;
  try {
    if (message.type === "grammar-kart-move" && !kartMovePending) {
      const seq = Number(currentPlayer()?.kart?.seq || 0) + 1;
      state.socket?.send({ type: "kart_move", lane: Number(message.lane), seq });
      kartMovePending = true;
    } else if (message.type === "grammar-kart-item-request") {
      state.socket?.send({ type: "kart_item" });
    } else if (message.type === "grammar-kart-weapon-request") {
      state.socket?.send({ type: "kart_weapon", weapon: message.weapon });
    } else if (message.type === "grammar-kart-answer-request") {
      const question = currentQuestion();
      if (question?.id === message.questionId && question?.occurrenceIndex === message.occurrenceIndex &&
          typeof message.answer === "string" &&
          (isVerbFormInput(question)
            ? Boolean(message.answer.trim()) || (message.answer === "" && message.timedOut === true)
            : message.answer === "" || question.opts?.includes(message.answer))) {
        state.socket?.send({
          type: "answer", questionId: question.id, occurrenceIndex: question.occurrenceIndex,
          answer: message.answer, timedOut: message.timedOut === true,
        });
      } else {
        kartFrame.contentWindow.postMessage({ type: "grammar-kart-error", code: "QUESTION_MISMATCH", message: "현재 문제를 다시 확인해 주세요." }, kartSiteOrigin());
      }
    }
  } catch (error) {
    kartMovePending = false;
    kartFrame.contentWindow.postMessage({ type: "grammar-kart-error", code: error.code, message: friendlyError(error) }, kartSiteOrigin());
  }
});

function mazeView(maze) {
  if (window.MazeArena && Array.isArray(maze?.layout)) return `<div class="maze-v2-host">${window.MazeArena.markup(maze)}</div>${state.feedback?.mazeMessage ? `<div class="feedback ${state.feedback.mazeTone || "correct"}" role="status">${escapeHtml(state.feedback.mazeMessage)}</div>` : ""}`;
  const visibleTiles = Array.isArray(maze.visibleTiles) ? maze.visibleTiles : [];
  const nearbyPlayers = Array.isArray(maze.nearbyPlayers) ? maze.nearbyPlayers : [];
  const tiles = new Map(visibleTiles.map((tile) => [`${tile.x}:${tile.y}`, tile.kind]));
  const nearby = new Map(nearbyPlayers.map((player) => [`${player.x}:${player.y}`, player]));
  const cells = [];
  for (let y = Number(maze.y) - 1; y <= Number(maze.y) + 1; y += 1) {
    for (let x = Number(maze.x) - 1; x <= Number(maze.x) + 1; x += 1) {
      const key = `${x}:${y}`;
      const kind = tiles.get(key);
      const player = nearby.get(key);
      const self = x === Number(maze.x) && y === Number(maze.y);
      const icons = { wall: "▦", key: "🔑", trap: "⚠", teleport: "✦", shield: "🛡️", spawn: "⌂", floor: "" };
      const label = self ? "내 위치" : player ? `${player.nickname} 위치` : kind ? `${kind} 칸` : "아직 보이지 않는 칸";
      cells.push(`<div class="maze-cell ${kind || "unknown"} ${self ? "self" : ""} ${player ? "rival" : ""}" role="gridcell" aria-label="${escapeHtml(label)}">
        ${self ? `<span class="maze-avatar" aria-hidden="true">●</span>` : player ? `<span class="maze-rival" aria-hidden="true">◆</span>` : `<span aria-hidden="true">${icons[kind] || ""}</span>`}
      </div>`);
    }
  }
  const moveCredits = Math.max(0, Number(maze.moveCredits || 0));
  const disabled = state.mazeBusy || state.connectionState !== "connected" || moveCredits <= 0;
  const directionNames = { up: "위", down: "아래", left: "왼쪽", right: "오른쪽" };
  const directionFor = (x, y) => {
    const dx = Number(x) - Number(maze.x);
    const dy = Number(y) - Number(maze.y);
    if (Math.abs(dx) + Math.abs(dy) !== 1) return "주변";
    return directionNames[dx > 0 ? "right" : dx < 0 ? "left" : dy > 0 ? "down" : "up"];
  };
  const nearbyObjective = visibleTiles.find((tile) => ["key", "teleport", "shield", "trap"].includes(tile.kind));
  const remainingTreasures = Number(maze.remainingTreasures ?? maze.treasuresRemaining);
  const treasureCue = Number.isFinite(remainingTreasures)
    ? `보물 ${Math.max(0, remainingTreasures)}개 남음`
    : "보물은 미궁 어딘가에 숨겨짐";
  const nearbyCue = nearbyPlayers.length
    ? `근처 ${nearbyPlayers.slice(0, 2).map((player) => `${escapeHtml(player.nickname)} · ${directionFor(player.x, player.y)}`).join(", ")}`
    : "근처에 다른 플레이어 없음";
  return `<section class="maze-stage" aria-labelledby="maze-title">
    <div class="maze-heading">
      <div><p class="eyebrow">GRAMMAR MAZE</p><h2 id="maze-title">문법 미궁 쟁탈전</h2></div>
      <span class="maze-credit">이동권 <strong>${moveCredits}</strong></span>
    </div>
    <div class="maze-inventory" aria-label="미궁 보유 아이템">
      <span>✨ 별가루 <strong>${Number(maze.starDust || 0)}</strong></span>
      <span>🔑 열쇠 <strong>${Number(maze.keys || 0)}</strong></span>
      <span>🛡️ 방패 <strong>${maze.shieldActive ? "ON" : "-"}</strong></span>
    </div>
    <div class="maze-cues" aria-label="미궁 탐색 정보">
      <span>🎯 ${treasureCue}</span>
      <span>🧭 ${nearbyObjective ? `${escapeHtml(nearbyObjective.kind)} · ${directionFor(nearbyObjective.x, nearbyObjective.y)}` : "다음 칸을 탐색하세요"}</span>
      <span>👀 ${nearbyCue}</span>
    </div>
    <div class="maze-playfield">
      <div class="maze-board" role="grid" aria-label="내 위치 주변 3 곱하기 3 미궁">${cells.join("")}</div>
      <div class="maze-controls" aria-label="미궁 이동 버튼">
        <button type="button" data-action="maze-move" data-direction="up" aria-label="위로 이동" ${disabled ? "disabled" : ""}>↑</button>
        <button type="button" data-action="maze-move" data-direction="left" aria-label="왼쪽으로 이동" ${disabled ? "disabled" : ""}>←</button>
        <span class="maze-control-center" aria-hidden="true">${state.mazeBusy ? "…" : "✦"}</span>
        <button type="button" data-action="maze-move" data-direction="right" aria-label="오른쪽으로 이동" ${disabled ? "disabled" : ""}>→</button>
        <button type="button" data-action="maze-move" data-direction="down" aria-label="아래로 이동" ${disabled ? "disabled" : ""}>↓</button>
      </div>
    </div>
    <p class="maze-help">문제를 맞혀 이동권을 얻고, 열쇠로 숨은 보물을 여세요. 빠른 정답 뒤 친구와 만나면 별가루를 가져올 수 있어요.</p>
    ${state.feedback?.mazeMessage ? `<div class="feedback ${state.feedback.mazeTone || "correct"}" role="status">${escapeHtml(state.feedback.mazeMessage)}</div>` : ""}
  </section>`;
}

const vaultTargetSelection = {};
document.addEventListener("change", (event) => {
  const select = event.target.closest?.("[data-vault-target]");
  if (!select) return;
  vaultTargetSelection[select.dataset.vaultTarget] = select.value;
  const button = select.closest(".vault-target-action")?.querySelector("[data-choice-id]");
  if (button) button.dataset.choiceId = select.value;
});

function treasureChoiceView(choices) {
  const run = currentPlayer()?.vaultRun || currentPlayer()?.vault_run || { unbanked: 0, depth: 0, shield: 0 };
  const depth = Math.max(0, Math.min(4, Number(run.depth || 0)));
  const risk = [15, 25, 40, 55, 70][depth];
  const actionIcon = { bank: "⬇", dive: "◆", raid: "⚔", switch: "⇄", mystery: "?" };
  const mysteryAvailable = choices.some((choice) => choice.strategy === "mystery");
  const actionButton = (choice, label) => `<button class="treasure-button vault-action ${escapeHtml(choice.strategy || "")}" type="button" data-action="treasure-choice" data-choice-id="${escapeHtml(choice.id)}" ${state.treasureBusy ? "disabled" : ""}><span class="vault-action-icon" aria-hidden="true">${actionIcon[choice.strategy] || "◇"}</span><strong>${escapeHtml(label || choice.label || "보물 선택")}</strong><span>${escapeHtml(choice.hint || "행동 기회 1회 사용")}</span></button>`;
  const targeted = ["raid", "switch"].map(strategy => {
    const options = choices.filter(choice => choice.strategy === strategy);
    if (!options.length) return "";
    const selected = options.find(choice => choice.id === vaultTargetSelection[strategy]) || options[0];
    return `<section class="vault-target-action"><label for="vault-target-${strategy}">${strategy === "switch" ? "점수를 바꿀 친구" : "보물을 가져올 친구"}</label><select id="vault-target-${strategy}" data-vault-target="${strategy}" ${state.treasureBusy ? "disabled" : ""}>${options.map(choice => {
      const rival = roomPlayers().find(player => player.id === choice.targetPlayerId);
      const name = choice.targetNickname || rival?.nickname || "상대";
      const shield = Number(rival?.vaultRun?.shield || 0) ? " · 방패" : "";
      return `<option value="${escapeHtml(choice.id)}" ${choice.id === selected.id ? "selected" : ""}>${escapeHtml(name)}${rival ? ` · ${Number(rival.score || 0)}점` : ""}${shield}</option>`;
    }).join("")}</select>${actionButton(selected, strategy === "switch" ? "점수 스위칭" : "보물 약탈")}</section>`;
  }).join("");
  return `<div class="treasure-stage" aria-labelledby="treasure-title">
    <div class="treasure-stage-copy"><p class="eyebrow">VAULT RUN · DEPTH ${depth + 1}</p><h1 id="treasure-title" tabindex="-1">보물을 확보할까, 더 내려갈까?</h1><p>행동은 한 번! 보물을 지키거나, 위험을 감수해 더 가져오세요.</p></div>
    <div class="vault-run-scene" style="--vault-heat:${risk}%"><div class="vault-loot"><span>들고 있는 보물</span><strong>${Number(run.unbanked || 0).toLocaleString()}점</strong><small>확보하면 내 점수에 더해져요</small></div><div class="vault-tunnel" aria-label="현재 깊이 ${depth + 1}단계"><i></i><i></i><i></i><i></i><i></i><b style="left:${depth * 23}%">나</b></div><div class="vault-risk"><span>다음 함정 확률</span><strong>${risk}%</strong><small>방패 ${Number(run.shield || 0)}개 · 교환권 ${Number(run.switchCharge || 0)}/1</small></div></div>
    ${mysteryAvailable ? '<p class="treasure-mystery-note"><strong>행운 상자</strong> · 개봉 전 결과는 비공개예요. 배수·랜덤 친구 선물·아주 드문 전체 초기화 중 하나가 서버에서 확정돼요.</p>' : ""}
    <div class="vault-final-warning" data-vault-warning hidden></div>
    <div class="treasure-grid">${choices.filter(choice => !["raid", "switch"].includes(choice.strategy)).map(choice => actionButton(choice)).join("")}${targeted}</div>
    ${state.feedback?.treasureMessage ? `<div class="feedback ${state.feedback.treasureTone || "correct"}" role="status">${escapeHtml(state.feedback.treasureMessage)}</div>` : ""}
  </div>`;
}

function isVerbFormInput(question) {
  return question?.type === "input" && String(questionId(question)).startsWith("g1_verb_forms_");
}

function typedAnswerHtml(key, answered) {
  const draft = state.typedAnswerDraft?.key === key ? state.typedAnswerDraft.value : "";
  const disabled = answered ? "disabled" : "";
  return `<form class="typed-answer" data-question-key="${escapeHtml(key)}">
    <input id="typed-verb-answer" name="verbAnswer" type="text" aria-label="영어 정답"
           placeholder="영어 정답 입력" value="${escapeHtml(draft)}" autocomplete="off"
           autocorrect="off" autocapitalize="none" spellcheck="false" maxlength="48" required ${disabled}>
    <button class="primary-button" type="submit" ${disabled}>제출</button>
  </form>`;
}

function answerButtonHtml(option, answered, currentKey, index = 0) {
  const value = String(option);
  let classes = "answer-button";
  if (state.chosenAnswer === value && state.pendingQuestionKey === currentKey) classes += " selected";
  if (state.feedback?.occurrenceKey === currentKey && state.feedback.answer === value) classes += " correct";
  if (state.feedback?.occurrenceKey === currentKey && !state.feedback.correct && state.feedback.selectedAnswer === value) classes += " wrong";
  return `<button class="${classes}" type="button" data-action="answer" data-answer="${escapeHtml(value)}" ${answered ? "disabled" : ""}><span class="answer-key" aria-hidden="true">${String.fromCharCode(65 + index)}</span><span>${escapeHtml(value)}</span></button>`;
}

function feedbackHtml(currentKey) {
  if (!state.feedback?.occurrenceKey) return "";
  const previous = state.feedback.occurrenceKey !== currentKey ? "직전 문제: " : "";
  if (state.feedback.correct) {
    return `<div class="feedback correct" role="status">${previous}정답! +${state.feedback.points || 100}점</div>`;
  }
  const answer = state.feedback.answer ? ` 정답은 ${escapeHtml(state.feedback.answer)}예요.` : "";
  return `<div class="feedback wrong" role="status">${previous}아쉬워요.${answer}</div>`;
}

function pendingAnswerHtml(currentKey) {
  if (state.pendingQuestionKey !== currentKey || state.feedback?.occurrenceKey === currentKey) return "";
  return `<p class="answer-pending" role="status" aria-live="polite">채점 중…</p>`;
}

function teacherLiveView() {
  if (roomMode() === "grammar_kart") return teacherKartLiveView();
  if (roomMode() === "grammar_escape") return teacherEscapeLiveView();
  const players = sortedPlayers();
  const average = players.length ? Math.round(players.reduce((sum, player) => sum + playerAccuracy(player), 0) / players.length) : 0;
  const totalAnswers = players.reduce((sum, player) => sum + playerAnswered(player), 0);
  const averageAnswers = players.length ? (totalAnswers / players.length).toFixed(1) : "0.0";
  const activePlayers = players.filter((player) => playerAnswered(player) > 0).length;
  return `
    <section class="screen game-layout" aria-labelledby="live-title">
      <article class="panel">
        ${roomHeader(`${modeLabel()} 진행 중`)}
        ${teacherAccountHtml()}
        <div class="game-status" style="margin-top:22px">
          <div class="mini-stat"><span>참가</span><strong>${players.length}명</strong></div>
          <div class="mini-stat"><span>반 평균</span><strong>${average}%</strong></div>
          <div class="mini-stat"><span>남은 시간</span><strong id="game-timer">${formatTime(remainingSeconds())}</strong></div>
        </div>
        ${roomMode() === "treasure_heist" ? treasureEventCardHtml() : roomMode() === "space_raiders" ? spaceTeacherEventHtml() : ""}
        <div class="section-title"><h2 id="live-title">개인 순위 · ${escapeHtml(resultMetricLabel())}</h2><span class="tag live">● LIVE</span></div>
        <button class="danger-button" style="margin:12px 0 18px" type="button" data-action="finish-room" ${state.busy ? "disabled" : ""}>게임 종료</button>
        ${leaderboardHtml(players)}
        ${isTeamMode() ? `<div class="leaderboard-divider"></div><div class="section-title"><h2>팀 순위 · 합산 점수</h2><span class="tag team-badge">🛡️ 팀전</span></div>${teamLeaderboardHtml()}` : ""}
      </article>
      <aside class="panel">
        <h2>진행 상황</h2>
        <p class="muted">학생별 정답률은 선생님 화면에만 표시됩니다.</p>
        <div class="stat-grid">
          <div class="stat-card"><strong>${totalAnswers}</strong><span>총 응답 수</span></div>
          <div class="stat-card"><strong>${averageAnswers}</strong><span>학생당 평균 응답</span></div>
          <div class="stat-card"><strong>${activePlayers}명</strong><span>응답한 학생</span></div>
        </div>
        ${teacherMiniReport(players)}
      </aside>
  </section>`;
}

function teacherKartLiveView() {
  const laps = state.room?.kartLaps ?? 1;
  const total = laps * 1800;
  const players = sortedPlayers();
  const clusters = new Map();
  players.forEach((player, index) => {
    const bucket = Math.floor(Number(player.kart?.distance || 0) / 35);
    const group = clusters.get(bucket) || [];
    group.push({ player, rank: index + 1 });
    clusters.set(bucket, group);
  });
  const markers = [...clusters.values()].map((group) => {
    const progress = Math.min(1, Math.max(0, Number(group[0].player.kart?.distance || 0) / total));
    const angle = -Math.PI / 2 + progress * Math.PI * 2;
    const ring = 37;
    const x = 50 + ring * Math.cos(angle);
    const y = 50 + (ring * .69) * Math.sin(angle);
    const names = group.map(({ player }) => playerName(player)).join(', ');
    const color = kartPaint[group[0].player.kart?.color] || kartPaint.cyan;
    return `<span class="kart-marker ${group.some(({ player }) => player.kart?.finishedAt) ? "finished" : ""}" style="left:${x.toFixed(2)}%;top:${y.toFixed(2)}%;--kart-marker:${color}" title="${escapeHtml(names)} · ${Math.round(Number(group[0].player.kart?.distance || 0))}m">${group.length > 1 ? `${group.length}명` : group[0].rank}</span>`;
  }).join("");
  const rows = players.map((player, index) => `<li><b>${Number(player.rank) > 0 ? `${Number(player.rank)}위` : "-"}</b><span>${escapeHtml(playerName(player))}</span><strong>${player.kart?.finishedAt ? formatTime((Number(player.kart.finishedAt) - Number(state.room?.startedAt || 0)) / 1000) : `${Math.round(Number(player.kart?.distance || 0))}m`}</strong><small>정답 ${playerCorrect(player)}/${playerAnswered(player)}</small></li>`).join("");
  const ended = roomStatus() === "finished";
  return `<section class="screen kart-teacher" aria-labelledby="kart-live-title">
    <div class="panel-header"><div><p class="eyebrow">GRAMMAR GRAND PRIX · ${ended ? "RESULT" : "LIVE"}</p><h1 id="kart-live-title">${ended ? "교실 레이스 결과" : "교실 레이스 트랙"}</h1><p>${players.length}명 레이싱${ended ? " · 경기 종료" : ` · 남은 시간 <strong id="game-timer">${formatTime(remainingSeconds())}</strong>`}</p></div>${ended ? "" : `<button class="danger-button" type="button" data-action="finish-room" ${state.busy ? "disabled" : ""}>게임 종료</button>`}</div>
    <div class="kart-teacher-grid"><div class="kart-teacher-track"><div class="kart-oval"><div class="kart-infield"><span>COASTAL CIRCUIT</span><b>🏁</b><small>${laps}랩 · ${total.toLocaleString()} m</small></div>${markers}</div><div class="kart-track-key">숫자 = 현재 순위 · 위치 = 전체 트랙 진행률</div></div>
    <div class="kart-teacher-board"><h2>🏆 ${ended ? "최종 순위" : "실시간 순위"}</h2><ol>${rows}</ol></div></div>
  </section>`;
}

function teacherEscapeLiveView() {
  const players = sortedEscapePlayers();
  const escaped = players.filter((player) => Boolean(escapeRecord(player).escapedAt)).length;
  const roomProgress = players.length
    ? (players.reduce((sum, player) => sum + Number(escapeRecord(player).roomsCleared || 0), 0) / players.length).toFixed(1)
    : "0.0";
  const teamMode = isTeamMode();
  return `<section class="screen game-layout" aria-labelledby="live-title">
    <article class="panel escape-teacher-panel">
      ${roomHeader("야간학교 탈출 진행 중")}
      ${teacherAccountHtml()}
      <div class="game-status" style="margin-top:22px">
        <div class="mini-stat"><span>탈출</span><strong>${escaped}명</strong></div>
        <div class="mini-stat"><span>${teamMode ? "팀 평균 방" : "평균 방 진행"}</span><strong>${roomProgress}/3</strong></div>
        <div class="mini-stat"><span>남은 시간</span><strong id="game-timer">${formatTime(remainingSeconds())}</strong></div>
      </div>
      <div class="section-title"><h2 id="live-title">${teamMode ? "팀 탈출 진행표" : "학생 탈출 진행표"}</h2><span class="tag live">● LIVE</span></div>
      <p class="muted">점수보다 방 진행과 탈출 시간이 먼저 표시됩니다. 단서 숫자와 조사 기회는 공개되지 않아요.</p>
      ${escapeProgressHtml(teamMode ? sortedEscapeTeams() : players, { team: teamMode })}
      ${teamMode ? `<div class="leaderboard-divider"></div><div class="section-title"><h2>개인 탈출 기록</h2><span class="tag">개별 기록</span></div>${escapeProgressHtml(players)}` : ""}
      <button class="danger-button" style="margin-top:18px" type="button" data-action="finish-room" ${state.busy ? "disabled" : ""}>게임 종료</button>
    </article>
    <aside class="panel">
      <h2>문법 풀이 현황</h2>
      <p class="muted">정답률은 교사 화면에서만 확인할 수 있어요.</p>
      <div class="stat-grid">
        <div class="stat-card"><strong>${players.length}명</strong><span>참가 학생</span></div>
        <div class="stat-card"><strong>${players.filter((player) => playerAnswered(player) > 0).length}명</strong><span>응답한 학생</span></div>
        <div class="stat-card"><strong>${players.reduce((sum, player) => sum + playerAnswered(player), 0)}</strong><span>총 응답 수</span></div>
      </div>
      ${teacherMiniReport(players)}
    </aside>
  </section>`;
}

function teacherMiniReport(players) {
  if (!players.length) return `<div class="empty-state">학생 기록을 기다리는 중이에요.</div>`;
  return `<div class="mini-report-heading">정답률 요약 <span>개인 순위와 별도 지표</span></div><div class="mini-report" aria-label="학생별 정답률 요약">${players.slice(0, 8).map((player) => `
    <div class="mini-report-row">
      <span class="mini-report-name">${escapeHtml(playerName(player))}</span>
      <span class="mini-report-detail">${playerAccuracy(player)}% 정답 · ${playerAnswered(player)}문항</span>
    </div>`).join("")}</div>`;
}

function serverRankedEntries(entries = []) {
  return [...entries]
    .filter((entry) => Number(entry?.rank) > 0)
    .sort((a, b) => Number(a.rank) - Number(b.rank));
}

function resultMetric(entry) {
  if (roomMode() === "grammar_kart") {
    const kart = entry.kart || {};
    return kart.finishedAt ? `${formatTime((Number(kart.finishedAt) - Number(state.room?.startedAt || 0)) / 1000)} 완주` : `${Math.round(Number(kart.distance || 0)).toLocaleString()}m`;
  }
  if (roomMode() === "space_raiders") return `${playerEnergy(entry).toLocaleString()} 에너지`;
  return `${playerScore(entry).toLocaleString()}점`;
}

function resultMetricLabel() {
  return roomMode() === "grammar_kart" ? "주행 기록" : roomMode() === "space_raiders" ? "에너지" : "교실 정답 점수";
}

function resultPodiumHtml(entries, { team = false, escape = false } = {}) {
  const ranked = serverRankedEntries(entries).filter((entry) => Number(entry.rank) <= 3);
  if (!ranked.length) {
    return `<div class="results-podium-empty" role="status">아직 참가 기록이 없어요.</div>`;
  }
  const byRank = [1, 2, 3].map((rank) => ({ rank, entries: ranked.filter((entry) => Number(entry.rank) === rank) })).filter((place) => place.entries.length);
  const crown = `<svg class="results-podium-crown" viewBox="0 0 64 48" aria-hidden="true"><path d="M8 13l14 12L32 6l10 19 14-12-5 27H13z"/><circle cx="8" cy="10" r="4"/><circle cx="32" cy="5" r="4"/><circle cx="56" cy="10" r="4"/></svg>`;
  const medal = (rank) => `<svg class="results-podium-medal" viewBox="0 0 44 52" aria-hidden="true"><path d="M9 2h11l2 19H11zM24 2h11l-2 19H22z"/><circle cx="22" cy="31" r="16"/><text x="22" y="37" text-anchor="middle">${rank}</text></svg>`;
  return `<ol class="results-podium" aria-label="최종 ${team ? "팀 " : ""}1위부터 3위">
    ${byRank.map(({ rank, entries: tied }) => {
      const people = tied.map((entry) => {
        const record = escape ? escapeRecord(entry) : null;
        const name = team ? `${Number(entry.teamNumber) || rank}팀` : playerName(entry);
        const detail = escape
          ? (record?.escapedAt ? escapeTimeLabel(record) : `${Number(record?.roomsCleared || 0)}/3개 방`)
          : (team ? `${Number(entry.score || 0).toLocaleString()}점` : resultMetric(entry));
        return `<div class="results-podium-person"><strong title="${escapeHtml(name)}">${escapeHtml(name)}</strong><span>${escapeHtml(detail)}</span></div>`;
      }).join("");
      return `<li class="results-podium-place results-podium-place-${rank}" data-result-reveal data-rank="${rank}">
        <div class="results-podium-emblem">${rank === 1 ? `<object class="results-winner-trophy" data="./assets/arena-v1/winner-trophy-v2.webp" type="image/webp" aria-label="우승 트로피">${crown}</object>` : medal(rank)}</div>
        <span class="results-podium-rank">${rank}위${tied.length > 1 ? ` · 공동 ${tied.length}명` : ""}</span>
        <div class="results-podium-people">${people}</div>
        <div class="results-podium-block" aria-hidden="true"><span>${rank}</span></div>
      </li>`;
    }).join("")}
  </ol>`;
}

function resultStageHtml(entries, options = {}) {
  const retention = state.room?.studentRecordRetention || state.report?.room?.studentRecordRetention;
  const notice = retention === "session" ? `<p class="results-retention-note">닉네임과 이번 게임 기록은 종료 30분 후 서버에서 삭제돼요. 다시 보려면 그 전에 확인해 주세요.</p>` : "";
  return `<section class="results-stage" data-results-stage data-has-winners="${serverRankedEntries(entries).length ? "1" : "0"}" aria-label="최종 시상대">
    <div class="results-confetti" aria-hidden="true">${Array.from({ length: 12 }, (_, index) => `<i style="--x:${4 + index * 8.1}%;--delay:${index * 45}ms;--drift:${(index - 6) * 5}px"></i>`).join("")}</div>
    <div class="results-stage-toolbar">
      <div><p class="eyebrow">FINAL RESULTS</p><h2 tabindex="-1">${escapeHtml(modeLabel())} ${options.team ? "챔피언 팀" : "챔피언"}</h2><p>${escapeHtml(options.escape ? "탈출 기록" : options.team ? "팀 합산 점수" : resultMetricLabel())}</p>${CLASSROOM_GAME_MODES.has(roomMode()) ? `<p>문법 정답 100점 + 연속 정답 보너스 · 게임 점수와 별도</p>` : ""}</div>
      <button class="results-sound-toggle" type="button" data-results-sound-toggle aria-pressed="false">소리 켜짐</button>
    </div>
    ${resultPodiumHtml(entries, options)}
    ${serverRankedEntries(entries).length ? `<button class="results-fanfare-replay" type="button" data-results-fanfare>팡파르 다시 듣기</button>` : ""}
  </section>${notice}`;
}

function studentLastAnswerHtml(me) {
  const answer = me.lastAnswer || me.last_answer;
  if (!answer) return "";
  const correct = Boolean(answer.correct);
  const chosen = answer.selectedAnswer;
  const choice = chosen === "" ? "시간 초과" : chosen == null ? "" : String(chosen);
  return `<div class="student-last-answer ${correct ? "is-correct" : "is-wrong"}">
    <div class="student-last-answer-heading"><strong>마지막 풀이</strong><span>${correct ? "정답" : "오답"}</span></div>
    ${answer.prompt ? `<p class="student-last-question">${escapeHtml(answer.prompt)}</p>` : ""}
    <div class="student-answer-review">${choice ? `<span>내 답 <b>${escapeHtml(choice)}</b></span>` : ""}
      <span>정답 <b>${escapeHtml(answer.correctAnswer || "")}</b></span></div>
  </div>`;
}

function studentResultView() {
  if (roomMode() === "grammar_escape") return studentEscapeResultView();
  const me = currentPlayer() || state.room?.result || {};
  const rank = Number(me.rank) > 0 ? Number(me.rank) : "-";
  const team = isTeamMode() ? currentTeam() : null;
  const won = team ? Number(team.rank) === 1 : rank === 1;
  const total = playerAnswered(me);
  const correct = playerCorrect(me);
  const elapsedLabel = playerAverageMs(me) ? `${(playerAverageMs(me) / 1000).toFixed(1)}초` : "—";
  const retention = state.room?.studentRecordRetention;
  return `
    <section class="screen panel student-result-summary" data-results-stage data-has-winners="${won ? "1" : "0"}" aria-labelledby="result-title">
      <header class="student-result-header">
        <div><p>${escapeHtml(modeLabel())} · 경기 종료</p><h1 id="result-title" tabindex="-1">${escapeHtml(playerName(me))}, 수고했어요!</h1></div>
        <button type="button" class="student-result-sound" data-results-sound-toggle aria-pressed="false">소리 켜짐</button>
      </header>
      <div class="student-result-record">
        <div class="student-record-rank"><span>내 순위</span><strong>${rank}<small>위</small></strong></div>
        <div class="student-record-metric"><span>${escapeHtml(resultMetricLabel())}</span><strong>${escapeHtml(resultMetric(me))}</strong></div>
        ${team ? `<div class="student-team-record">우리 팀 ${Number(team.rank) || "-"}위 · ${Number(team.score || 0).toLocaleString()}점</div>` : ""}
      </div>
      <div class="student-result-stats" aria-label="학습 결과">
        <div><strong>${total ? `${playerAccuracy(me)}%` : "—"}</strong><span>정답률</span></div>
        <div><strong>${correct}<small> / ${total}</small></strong><span>정답 / 응답</span></div>
        <div><strong>${elapsedLabel}</strong><span>${roomMode() === "grammar_kart" ? "평균 판정 간격" : "평균 응답"}</span></div>
      </div>
      ${studentLastAnswerHtml(me) || `<p class="student-result-review-note">${total ? `오답 ${Math.max(0, total - correct)}문항 · 기록을 확인하고 다시 도전해 보세요.` : "이번 경기에서 제출한 답이 없어요."}</p>`}
      <div class="student-result-actions">
        <button class="primary-button" type="button" data-action="back-role">다른 방 참가하기</button>
        <a class="button secondary-button" href="${soloGameUrl()}">혼자 연습하기</a>
      </div>
      <section class="student-result-ranking" aria-labelledby="student-rank-title">
        <div class="student-result-ranking-heading"><h2 id="student-rank-title">최종 순위</h2><button type="button" class="student-result-replay" data-results-fanfare>팡파르 다시 듣기</button></div>
        ${team ? teamLeaderboardHtml() : ""}
        ${leaderboardHtml(sortedPlayers())}
      </section>
      ${retention === "session" ? `<p class="student-result-retention">이번 경기 기록은 종료 30분 후 삭제돼요.</p>` : ""}
    </section>`;
}

function studentEscapeResultView() {
  const me = currentPlayer() || state.room?.result || {};
  const record = escapeRecord(me);
  const escaped = Boolean(record.escapedAt);
  const podiumEntries = isTeamMode() ? teamLeaderboard() : roomPlayers();
  const ownRank = Number(me.rank) > 0 ? `${Number(me.rank)}위` : "집계 중";
  return `<section class="screen panel escape-result result-screen" aria-labelledby="result-title">
    ${resultStageHtml(podiumEntries, { team: isTeamMode(), escape: true })}
    <div class="result-hero">
      <div class="result-rank result-rank-text" aria-label="내 순위 ${ownRank}">${ownRank}</div>
      <p class="eyebrow">MY NIGHT SCHOOL RECORD</p>
      <h1 id="result-title">${escaped ? "야간학교 탈출 성공" : "탐색 기록"}</h1>
      <p class="lead">${escaped ? `${escapeTimeLabel(record)}에 마지막 문을 열었어요.` : "시간이 끝났어요. 다음 방에서 다시 단서를 찾아보세요."}</p>
    </div>
    <div class="stat-grid">
      <div class="stat-card"><strong>${Number(record.roomsCleared || 0)}/3</strong><span>연 방</span></div>
      <div class="stat-card"><strong>${Number(record.discoveredCount || 0)}</strong><span>현재 방 단서</span></div>
      <div class="stat-card"><strong>${escaped ? escapeTimeLabel(record).replace(" 탈출", "") : "-"}</strong><span>탈출 시간</span></div>
    </div>
    <div class="escape-learning-metrics"><span>내 문법 기록</span><strong>${playerScore(me).toLocaleString()}점</strong><strong>정답률 ${playerAccuracy(me)}%</strong><strong>맞힌 문제 ${playerCorrect(me)} / 푼 문제 ${playerAnswered(me)}개</strong></div>
    <div class="button-row"><button class="primary-button" type="button" data-action="back-role">다른 방 참가하기</button><a class="button secondary-button" style="display:grid;place-items:center;text-decoration:none" href="${soloGameUrl()}">혼자 연습하기</a></div>
  </section>`;
}

function reportRows() {
  const source = state.report?.results || state.report?.players || state.report?.leaderboard || sortedPlayers();
  return Array.isArray(source) ? source : [];
}

function teacherReportView() {
  if (roomMode() === "grammar_escape") return teacherEscapeReportView();
  const players = reportRows();
  const teams = state.report?.teamLeaderboard || state.report?.team_leaderboard || state.room?.teamLeaderboard || [];
  const classAccuracy = players.length ? Math.round(players.reduce((sum, player) => sum + playerAccuracy(player), 0) / players.length) : 0;
  const totalCorrect = players.reduce((sum, player) => sum + playerCorrect(player), 0);
  const reportRoom = state.report?.room || state.room || {};
  const reportMode = reportRoom.mode || reportRoom.gameMode || state.roomConfig?.mode || roomMode();
  const reportDuration = Number(reportRoom.durationSeconds ?? reportRoom.duration_seconds ?? state.roomConfig?.durationSeconds ?? 0);
  const reportQuestionCount = Number(reportRoom.questionCount ?? reportRoom.question_count ?? state.roomConfig?.questionCount ?? 0);
  return `
    <section class="screen room-shell" aria-labelledby="report-title">
      <article class="panel">
        <div class="panel-header">
          <div>
            <p class="eyebrow">PRIVATE TEACHER REPORT</p>
            <h1 id="report-title">게임 결과</h1>
            <p class="muted">방 ${escapeHtml(state.roomCode)} · ${escapeHtml(selectedUnitLabel())}</p>
            <div class="room-meta" aria-label="게임 설정"><span class="tag mode-tag">${escapeHtml(modeLabel(reportMode))}</span><span class="tag">${reportDuration ? `${escapeHtml(formatTime(reportDuration))} 제한 시간` : "제한 시간 정보 없음"}</span><span class="tag">${reportQuestionCount || "-"}문항</span></div>
            ${teacherAccountHtml()}
          </div>
          <button class="back-button" type="button" data-action="leave-room">끝내기</button>
        </div>
        <div class="stat-grid">
          <div class="stat-card"><strong>${players.length}명</strong><span>참가 학생</span></div>
          <div class="stat-card"><strong>${classAccuracy}%</strong><span>반 정답률</span></div>
          <div class="stat-card"><strong>${totalCorrect}</strong><span>총 정답 수</span></div>
        </div>
      </article>
      <article class="panel result-screen">${resultStageHtml(isTeamMode() ? teams : players, { team: isTeamMode() })}</article>
      ${isTeamMode() && Array.isArray(teams) && teams.length ? `<article class="panel"><div class="section-title"><h2>팀별 결과</h2><span class="tag team-badge">🛡️ 합산 점수</span></div>${teamLeaderboardHtml(teams)}</article>` : ""}
      <article class="panel">
        <div class="section-title"><h2>개인별 기록</h2><span class="tag">교사 전용 · 정답률 포함</span></div>
        <div class="table-wrap">
          <table class="report-table">
            <thead><tr><th scope="col">순위</th><th scope="col">닉네임</th><th scope="col">${resultMetricLabel()}</th><th scope="col">정답률</th><th scope="col">정답 수</th><th scope="col">응답 수</th><th scope="col">${reportMode === "grammar_kart" ? "평균 판정 간격" : "평균 응답"}</th></tr></thead>
            <tbody>${players.map((player) => `<tr>
              <td>${Number(player.rank) > 0 ? `${Number(player.rank)}위` : "-"}</td>
              <td><strong>${escapeHtml(playerName(player))}</strong></td>
              <td>${escapeHtml(resultMetric(player))}</td>
              <td>${playerAccuracy(player)}%</td>
              <td>${playerCorrect(player)}개</td>
              <td>${playerAnswered(player)}개</td>
              <td>${playerAverageMs(player) ? `${(playerAverageMs(player) / 1000).toFixed(1)}초` : "-"}</td>
            </tr>`).join("") || `<tr><td colspan="7">집계된 학생 기록이 없어요.</td></tr>`}</tbody>
          </table>
        </div>
        <div class="button-row">
          <button class="primary-button" type="button" data-action="new-room">새 게임방 만들기</button>
          <a class="button secondary-button" style="display:grid;place-items:center;text-decoration:none" href="${soloGameUrl()}">혼자 하기 화면</a>
        </div>
      </article>
  </section>`;
}

function teacherEscapeReportView() {
  const players = sortedEscapePlayers(reportRows());
  const teams = sortedEscapeTeams(state.report?.teamLeaderboard || state.report?.team_leaderboard || state.room?.teamLeaderboard || []);
  const escaped = players.filter((player) => Boolean(escapeRecord(player).escapedAt)).length;
  return `<section class="screen room-shell" aria-labelledby="report-title">
    <article class="panel"><div class="panel-header"><div><p class="eyebrow">PRIVATE TEACHER REPORT</p><h1 id="report-title">야간학교 탈출 결과</h1><p class="muted">방 ${escapeHtml(state.roomCode)} · ${escapeHtml(selectedUnitLabel())}</p>${teacherAccountHtml()}</div><button class="back-button" type="button" data-action="leave-room">끝내기</button></div>
      <div class="stat-grid"><div class="stat-card"><strong>${players.length}명</strong><span>참가 학생</span></div><div class="stat-card"><strong>${escaped}명</strong><span>탈출 성공</span></div><div class="stat-card"><strong>${players.length ? Math.round((escaped / players.length) * 100) : 0}%</strong><span>탈출률</span></div></div></article>
    <article class="panel result-screen">${resultStageHtml(isTeamMode() ? teams : players, { team: isTeamMode(), escape: true })}</article>
    ${isTeamMode() && Array.isArray(teams) && teams.length ? `<article class="panel"><div class="section-title"><h2>팀별 탈출 진행</h2><span class="tag team-badge">🛡️ 공유 진행</span></div>${escapeProgressHtml(teams, { team: true })}</article>` : ""}
    <article class="panel"><div class="section-title"><h2>개인별 탈출 기록</h2><span class="tag">교사 전용 · 전체 기록</span></div><div class="table-wrap"><table class="report-table escape-report-table"><thead><tr><th scope="col">순위</th><th scope="col">닉네임</th><th scope="col">방 진행</th><th scope="col">탈출 시간</th><th scope="col">점수</th><th scope="col">정답률</th><th scope="col">정답 수</th><th scope="col">응답 수</th></tr></thead><tbody>${players.map((player) => { const record = escapeRecord(player); return `<tr><td>${Number(player.rank) > 0 ? `${Number(player.rank)}위` : "-"}</td><td><strong>${escapeHtml(playerName(player))}</strong></td><td>${Number(record.roomsCleared || 0)}/3</td><td>${escapeTimeLabel(record)}</td><td>${escapeHtml(resultMetric(player))}</td><td>${playerAccuracy(player)}%</td><td>${playerCorrect(player)}개</td><td>${playerAnswered(player)}개</td></tr>`; }).join("") || `<tr><td colspan="8">집계된 학생 기록이 없어요.</td></tr>`}</tbody></table></div><div class="button-row"><button class="primary-button" type="button" data-action="new-room">새 게임방 만들기</button><a class="button secondary-button" style="display:grid;place-items:center;text-decoration:none" href="${soloGameUrl()}">혼자 하기 화면</a></div></article>
  </section>`;
}

function captureFocus() {
  const active = document.activeElement;
  if (!active || !app.contains(active)) return null;
  return {
    id: active.id,
    name: active.getAttribute("name"),
    action: active.dataset?.action,
    answer: active.dataset?.answer,
    hotspotId: active.dataset?.hotspotId,
    start: typeof active.selectionStart === "number" ? active.selectionStart : null,
    end: typeof active.selectionEnd === "number" ? active.selectionEnd : null,
  };
}

function restoreFocus(saved) {
  if (!saved) return false;
  let target = saved.id ? document.getElementById(saved.id) : null;
  if (!target && saved.name) target = app.querySelector(`[name="${CSS.escape(saved.name)}"]`);
  if (!target && saved.action) {
    const answer = saved.answer ? `[data-answer="${CSS.escape(saved.answer)}"]` : "";
    const hotspot = saved.hotspotId ? `[data-hotspot-id="${CSS.escape(saved.hotspotId)}"]` : "";
    target = app.querySelector(`[data-action="${CSS.escape(saved.action)}"]${answer}${hotspot}`);
  }
  if (!target || target.disabled) return false;
  target.focus({ preventScroll: true });
  if (saved.start !== null && typeof target.setSelectionRange === "function") {
    target.setSelectionRange(saved.start, saved.end);
  }
  return true;
}

function ensureGameTypeStyles() {
  if (document.querySelector('link[data-game-type-styles]')) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "./game-type.css";
  link.dataset.gameTypeStyles = "true";
  document.head.appendChild(link);
}

function render() {
  const savedFocus = captureFocus();
  const previousQuestionKey = state.renderedQuestionKey;
  let html;
  if (!state.role) html = roleChooser();
  else if (state.role === "student" && !state.room) html = studentJoinView();
  else if (state.role === "teacher" && !state.room) html = teacherSetupView();
  else {
    const status = roomStatus();
    if (state.role === "student") {
      html = status === "waiting" ? studentLobbyView() : status === "playing" ? studentPlayView() : studentResultView();
    } else {
      html = status === "waiting" ? teacherLobbyView() : status === "playing" ? teacherLiveView() : teacherReportView();
    }
  }
  if (state.room || (state.role === "teacher" && isTeacherAuthenticated())) ensureGameTypeStyles();
  document.body.classList.toggle("entry-mode", !state.room && (!state.role || (state.role === "teacher" && !isTeacherAuthenticated())));
  const kartPlaying = state.role === "student" && state.room && roomStatus() === "playing" && roomMode() === "grammar_kart";
  if (kartPlaying) {
    renderKartStudent();
    ensureClock();
    return;
  }
  kartFrame = null;
  kartMovePending = false;
  const classroomPlaying = state.role === "student" && state.room && roomStatus() !== "finished" && CLASSROOM_GAME_MODES.has(roomMode());
  if (classroomPlaying) {
    document.body.classList.remove("escape-active");
    renderClassroomGame();
    gameAudio.sync();
    if (roomStatus() === "playing") ensureClock();
    return;
  }
  if (classroomHost) {
    classroomHost.destroy();
    classroomHost = null;
  }
  app.innerHTML = `${reconnectPanel()}${html}`;
  document.body.classList.toggle("escape-active", Boolean(document.querySelector(".escape-layout")));
  const escapePlaying = !state.escapeAmbientBlocked
    && Boolean(document.querySelector(".escape-layout"))
    && state.connectionState === "connected"
    && roomStatus() === "playing"
    && !escapeState()?.escapedAt;
  if (escapePlaying) escapeAudioInstance()?.startAmbient?.();
  else escapeAudioInstance()?.stopAmbient?.();
  gameAudio.sync();
  bindEvents();
  const resultIdentity = state.room && roomStatus() === "finished" ? `${state.roomCode}-${state.room?.startedAt || state.room?.finishedAt || ""}` : "";
  const enteringResults = Boolean(resultIdentity && displayedResultIdentity !== resultIdentity);
  displayedResultIdentity = resultIdentity;
  updateResultPresentation(app, resultIdentity).catch(() => {});
  if (enteringResults) {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    app.querySelector("[data-results-stage] #result-title, [data-results-stage] h2")?.focus({ preventScroll: true });
  }
  const restored = enteringResults ? false : restoreFocus(savedFocus);
  if (savedFocus?.action === "answer" && !restored) state.needsQuestionFocus = true;
  const nextQuestionKey = questionOccurrenceKey();
  const questionChanged = Boolean(previousQuestionKey && nextQuestionKey && previousQuestionKey !== nextQuestionKey);
  state.renderedQuestionKey = nextQuestionKey || null;
  if (questionChanged && state.needsQuestionFocus) {
    document.querySelector("#question-title")?.focus({ preventScroll: true });
    state.needsQuestionFocus = false;
  }
  if (questionChanged) state.typedAnswerDraft = null;
  if (state.room && roomStatus() === "playing") ensureClock();
  else stopClock();
}

function bindEvents() {
  const answerForm = app.querySelector(".typed-answer");
  if (answerForm) {
    answerForm.addEventListener("input", () => {
      state.typedAnswerDraft = { key: answerForm.dataset.questionKey, value: answerForm.elements.verbAnswer.value };
    });
    answerForm.addEventListener("submit", submitAnswer);
  }
  app.querySelectorAll("[data-action]").forEach((element) => {
    const action = element.dataset.action;
    if (action === "choose-student") element.addEventListener("click", chooseStudent);
    if (action === "choose-teacher") element.addEventListener("click", chooseTeacher);
    if (action === "back-role") element.addEventListener("click", backToRole);
    if (action === "leave-room") element.addEventListener("click", leaveRoom);
    if (action === "copy-room-link") element.addEventListener("click", async () => {
      const url = new URL("./", location.href);
      url.search = new URLSearchParams({ join: "1", room: state.roomCode }).toString();
      try { await navigator.clipboard.writeText(url.href); setStatus("학생 입장 링크를 복사했어요.", "success"); }
      catch { setStatus("링크를 복사하지 못했어요. 학생에게 방 번호를 알려 주세요.", "error"); }
    });
    if (action === "start-room") element.addEventListener("click", startRoom);
    if (action === "finish-room") element.addEventListener("click", finishRoom);
    if (action === "answer") element.addEventListener("click", submitAnswer);
    if (action === "treasure-choice") element.addEventListener("click", chooseTreasure);
    if (action === "toggle-treasure-event") element.addEventListener("click", toggleTreasureEvent);
    if (action === "maze-move") element.addEventListener("click", moveMaze);
    if (action === "space-planet") element.addEventListener("click", chooseSpacePlanet);
    if (action === "space-target") element.addEventListener("click", resolveSpaceEffect);
    if (action === "escape-inspect") element.addEventListener("click", inspectEscapeHotspot);
    if (action === "escape-unlock") element.addEventListener("click", unlockEscapeDoor);
    if (["escape-puzzle-set", "escape-puzzle-move", "escape-puzzle-spin"].includes(action)) element.addEventListener("click", () => {
      const kind = action.replace("escape-puzzle-", "");
      state.escapePuzzleDraft = updateEscapePuzzleDraft(escapeState(), state.escapePuzzleDraft, { kind, index: Number(element.dataset.index), value: element.dataset.value, delta: Number(element.dataset.delta || 0) });
      render();
    });
    if (action === "escape-puzzle-confirm") element.addEventListener("click", () => sendEscapeAction("unlock", { code: escapePuzzleCode(escapeState(), state.escapePuzzleDraft) }));
    if (action === "toggle-escape-question") element.addEventListener("click", toggleEscapeQuestion);
    if (action === "escape-open-question") element.addEventListener("click", openEscapeQuestion);
    if (action === "new-room") element.addEventListener("click", newRoom);
    if (action === "retry-connection") element.addEventListener("click", retryConnection);
    if (action === "teacher-login") element.addEventListener("click", teacherLogin);
    if (action === "teacher-logout") element.addEventListener("click", logoutTeacher);
    if (action === "reopen-teacher") element.addEventListener("click", reopenTeacherRoom);
    if (action === "select-game") element.addEventListener("click", () => {
      state.selectedGameMode = element.dataset.gameMode || "";
      if (state.teacherSetupDraft) {
        state.teacherSetupDraft = { ...state.teacherSetupDraft, mode: state.selectedGameMode };
        sessionStorage.setItem(TEACHER_SETUP_KEY, JSON.stringify(state.teacherSetupDraft));
      }
      state.teacherSetupStep = 2;
      render();
    });
    if (action === "change-game") element.addEventListener("click", () => {
      saveTeacherDraft();
      state.teacherSetupStep = 1;
      render();
    });
  });

  document.querySelector("#join-form")?.addEventListener("submit", joinRoom);
  document.querySelector("#create-form")?.addEventListener("submit", createRoom);
  const codeInput = document.querySelector("#room-code");
  codeInput?.addEventListener("paste", (event) => {
    event.preventDefault();
    const pasted = event.clipboardData?.getData("text") || "";
    const start = codeInput.selectionStart ?? codeInput.value.length;
    const end = codeInput.selectionEnd ?? start;
    codeInput.value = sanitizeCode(codeInput.value.slice(0, start) + pasted + codeInput.value.slice(end));
    codeInput.dispatchEvent(new Event("input", { bubbles: true }));
  });
  codeInput?.addEventListener("input", () => {
    codeInput.value = sanitizeCode(codeInput.value);
    state.roomCode = codeInput.value;
    previewKartJoin(codeInput.value);
  });
  document.querySelector("#nickname")?.addEventListener("input", (event) => { state.joinNickname = event.target.value; });
  if (codeInput?.value.length === 6 && kartJoinMode !== "grammar_kart") previewKartJoin(codeInput.value);
  else if (kartJoinMode === "grammar_kart") paintKartJoinPreview();
  app.querySelectorAll("[data-kart-design]").forEach(button => button.addEventListener("click", () => {
    kartJoinDesign = button.dataset.kartDesign;
    app.querySelectorAll("[data-kart-design]").forEach(item => item.setAttribute("aria-pressed", String(item === button)));
    localStorage.setItem("grammar-kart-design", kartJoinDesign); paintKartJoinPreview();
  }));
  app.querySelectorAll("[data-kart-color]").forEach(button => button.addEventListener("click", () => {
    kartJoinColor = button.dataset.kartColor;
    app.querySelectorAll("[data-kart-color]").forEach(item => item.setAttribute("aria-pressed", String(item === button)));
    localStorage.setItem("grammar-kart-color", kartJoinColor); paintKartJoinPreview();
  }));
  const escapeCodeInput = document.querySelector("#escape-code");
  escapeCodeInput?.addEventListener("input", () => {
    state.escapeCode = sanitizeCode(escapeCodeInput.value).slice(0, 3);
    escapeCodeInput.value = state.escapeCode;
  });
  escapeCodeInput?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      unlockEscapeDoor();
    }
  });
  app.querySelectorAll('input[name="grade"]').forEach((input) => input.addEventListener("change", (event) => {
    const grade = event.target.value;
    state.unitSearch = "";
    const search = document.querySelector("#unit-search");
    if (search) search.value = "";
    const board = document.querySelector("#unit-board");
    if (board) board.innerHTML = unitBoardHtml(grade, "", state.unitSearch);
    refreshMissionSummary();
  }));
  document.querySelector("#unit-search")?.addEventListener("input", (event) => {
    state.unitSearch = event.target.value;
    const grade = document.querySelector('input[name="grade"]:checked')?.value || "g1";
    const selected = document.querySelector('input[name="unitKey"]:checked')?.value || "";
    const board = document.querySelector("#unit-board");
    if (board) board.innerHTML = unitBoardHtml(grade, selected, state.unitSearch);
    refreshMissionSummary();
  });
  document.querySelector("#unit-board")?.addEventListener("change", (event) => {
    if (event.target?.matches('input[name="unitKey"]')) refreshMissionSummary();
  });
  app.querySelectorAll('input[name="questionCount"], input[name="durationSeconds"]').forEach((input) => input.addEventListener("change", refreshMissionSummary));
  app.querySelectorAll('input[name="kartLaps"]').forEach((input) => input.addEventListener("change", () => {
    const recommended = { 1: "180", 3: "300", 5: "600" }[input.value];
    const duration = document.querySelector(`#create-form input[name="durationSeconds"][value="${recommended}"]`);
    if (duration) duration.checked = true;
    refreshMissionSummary();
  }));
  app.querySelectorAll('input[name="playStyle"]').forEach((input) => input.addEventListener("change", toggleTeamSettings));
  toggleTeamSettings();
  applyTeacherDraft();
  refreshMissionSummary();
}

function toggleTeamSettings() {
  const selected = document.querySelector('input[name="playStyle"]:checked')?.value;
  const teamField = document.querySelector("#team-count-field");
  if (teamField) teamField.hidden = selected !== "team";
}

function refreshMissionSummary() {
  const form = document.querySelector("#create-form");
  const summary = document.querySelector("#mission-summary");
  if (!form) return;
  const data = new FormData(form);
  const grade = String(data.get("grade") || "g1");
  const unitKey = String(data.get("unitKey") || "");
  const questionCount = Number(data.get("questionCount") || 0);
  const durationSeconds = Number(data.get("durationSeconds") || 0);
  const custom = grade === "custom";
  const title = custom ? state.localSet?.title || "내 문제 세트" : "";
  if (summary) summary.innerHTML = missionSummaryHtml({ grade, unitKey, questionCount, durationSeconds, custom, title });
  const sticky = document.querySelector("#setup-summary");
  if (sticky) sticky.textContent = `${custom ? title : unitLabel(grade, unitKey)} · ${questionCount}문항 · ${formatTime(durationSeconds)}`;
}

function moveMaze(eventOrDirection) {
  const direction = typeof eventOrDirection === "string"
    ? eventOrDirection
    : eventOrDirection.currentTarget?.dataset.direction;
  const maze = currentPlayer()?.maze;
  if (!maze || state.mazeBusy || Number(maze.moveCredits || 0) <= 0) return;
  if (!["up", "down", "left", "right"].includes(direction)) return;
  state.mazeBusy = true;
  state.feedback = { ...(state.feedback || {}), mazeMessage: "서버가 이동 경로를 확인하고 있어요…", mazeTone: "correct" };
  render();
  try {
    state.socket?.send({
      type: "maze_move",
      seq: Number(maze.nextMoveSeq || 0),
      direction,
    });
  } catch (error) {
    state.mazeBusy = false;
    setStatus(friendlyError(error), "error");
    render();
  }
}

function handleMazeKeydown(event) {
  if (state.role !== "student" || roomMode() !== "maze_heist" || roomStatus() !== "playing") return;
  if (["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(event.target?.tagName)) return;
  const direction = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" }[event.key];
  if (!direction) return;
  event.preventDefault();
  moveMaze(direction);
}

function chooseTreasure(event) {
  if (state.treasureBusy) return;
  const choiceId = event.currentTarget.dataset.choiceId;
  if (!choiceId) return;
  state.treasureBusy = true;
  setStatus("금고를 여는 중…");
  render();
  try {
    state.socket?.send({ type: "treasure_choice", choiceId });
  } catch (error) {
    state.treasureBusy = false;
    setStatus(friendlyError(error), "error");
    render();
  }
}

function sendSpaceAction(action, payload = {}) {
  const space = currentPlayer()?.space || currentPlayer()?.space_state;
  if (!space || state.spaceBusy || state.connectionState !== "connected" || roomStatus() !== "playing") return;
  const seq = Number(space.seq);
  if (!Number.isInteger(seq) || seq < 0) {
    setStatus("우주 항로 순서를 확인하지 못했어요. 잠시 뒤 다시 시도해 주세요.", "error");
    return;
  }
  state.spaceBusy = true;
  render();
  try {
    state.socket?.send({ type: "space_action", action, seq, ...payload });
  } catch (error) {
    state.spaceBusy = false;
    setStatus(friendlyError(error), "error");
    render();
  }
}

function chooseSpacePlanet(event) {
  const planetId = event.currentTarget.dataset.planetId;
  if (planetId) sendSpaceAction("choose_planet", { planetId });
}

function resolveSpaceEffect(event) {
  const targetPlayerId = event.currentTarget.dataset.targetPlayerId;
  if (targetPlayerId) sendSpaceAction("resolve_effect", { targetPlayerId });
}

function toggleTreasureEvent() {
  if (!state.treasureEvent) return;
  state.treasureEventOpen = !state.treasureEventOpen;
  render();
}

function toggleEscapeQuestion() {
  if (!state.escapeQuestionOpen) {
    openEscapeQuestion();
    return;
  }
  state.escapeQuestionOpen = false;
  render();
}

function openEscapeQuestion() {
  if (!state.escapeQuestionOpen) {
    state.escapeQuestionOpen = true;
    render();
  }
  window.setTimeout(() => {
    const question = document.querySelector("#escape-question");
    if (!question) return;
    question.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      block: "start",
    });
    document.querySelector("#question-title")?.focus({ preventScroll: true });
  }, 0);
}

function sendEscapeAction(action, { hotspotId, code } = {}) {
  const escape = escapeState();
  if (!escape || state.escapeBusy || state.connectionState !== "connected" || roomStatus() !== "playing") return;
  const seq = Number(escape.seq);
  if (!Number.isInteger(seq) || seq < 0) {
    setStatus("조사 상태를 확인하지 못했어요. 잠시 뒤 다시 시도해 주세요.", "error");
    return;
  }
  if (action === "unlock" && escapeRetrySeconds(escape) > 0) return;
  state.escapeBusy = true;
  state.escapeAction = action;
  state.feedback = null;
  render();
  try {
    state.socket?.send({
      type: "escape_action",
      action,
      seq,
      ...(hotspotId ? { hotspotId } : {}),
      ...(code ? { code } : {}),
    });
  } catch (error) {
    state.escapeBusy = false;
    state.escapeAction = null;
    setStatus(friendlyError(error), "error");
    render();
  }
}

function inspectEscapeHotspot(event) {
  const hotspotId = event.currentTarget.dataset.hotspotId;
  if (hotspotId) sendEscapeAction("inspect", { hotspotId });
}

function unlockEscapeDoor() {
  const code = sanitizeCode(state.escapeCode);
  state.escapeCode = code;
  if (code.length !== 3) {
    setStatus("수첩을 보고 숫자 세 자리를 입력해 주세요.", "error");
    document.querySelector("#escape-code")?.focus();
    return;
  }
  sendEscapeAction("unlock", { code });
}

function chooseStudent() {
  state.role = "student";
  state.view = "join";
  setStatus();
  render();
  window.setTimeout(() => document.querySelector(state.roomCode ? "#nickname" : "#room-code")?.focus(), 0);
}

async function chooseTeacher() {
  state.role = "teacher";
  state.view = "setup";
  setStatus();
  if (state.teacherAuthLoading) {
    render();
    return;
  }
  await loadTeacherSession();
}

function retryConnection() {
  setStatus("서버에 다시 연결하고 있어요…");
  state.socket?.retry();
  render();
}

function teacherLogin() {
  if (state.teacherAuthLoading) return;
  if (state.teacherSession?.authenticated || isLoopback()) {
    chooseTeacher();
    return;
  }
  if (state.teacherSession?.configured !== true) {
    setStatus("교사 로그인 연결 상태를 먼저 확인해 주세요.", "error");
    return;
  }
  saveTeacherDraft();
  location.assign(roomApi.loginUrl(teacherReturnTo()));
}

async function logoutTeacher() {
  state.busy = true;
  render();
  let confirmed = false;
  try {
    await roomApi.logoutTeacher();
    confirmed = true;
  } catch (error) {
    confirmed = error instanceof ApiError && error.status === 401;
    resetConnection();
    stopClock();
    state.busy = false;
    if (!confirmed) {
      setStatus("서버에서 로그아웃을 확인하지 못했어요. 다시 시도해 주세요.", "error");
      render();
      return;
    }
  }
  resetConnection();
  stopClock();
  resetTreasureEventState();
  state.role = null;
  state.room = null;
  state.report = null;
  state.roomConfig = null;
  state.roomCode = "";
  state.teacherSession = null;
  state.teacherLoginRequired = false;
  state.busy = false;
  updateUrl("");
  setStatus("교사 로그아웃을 완료했어요.", "success");
  render();
}

async function reopenTeacherRoom() {
  state.role = "teacher";
  state.room = null;
  state.busy = true;
  render();
  setStatus(`방 ${state.roomCode} 교사 화면을 확인하고 있어요…`);
  try {
    const session = await loadTeacherSession({ quiet: true });
    if (!session?.authenticated && !isLoopback()) {
      state.busy = false;
      setStatus("교사 로그인이 필요해요.", "error");
      render();
      return;
    }
    const payload = await roomApi.getTeacherRoomState(state.roomCode);
    state.room = setRoomFromPayload(payload);
    state.busy = false;
    state.teacherLoginRequired = false;
    connectLiveRoom();
    setStatus("교사 화면을 다시 열었어요.", "success");
    if (roomStatus() === "finished") await loadTeacherReport();
    render();
  } catch (error) {
    state.busy = false;
    if (handleTeacherAuthError(error)) return;
    setStatus(friendlyError(error), "error");
    render();
  }
}

function backToRole() {
  if (state.role === "student") clearStudentCredentials();
  updateUrl("");
  resetToRole();
}

function leaveRoom() {
  if (state.role === "student") clearStudentCredentials();
  updateUrl("");
  resetToRole();
}

function newRoom() {
  resetConnection();
  stopClock();
  resetTreasureEventState();
  state.role = "teacher";
  state.room = null;
  state.report = null;
  state.roomConfig = null;
  state.roomCode = "";
  state.escapeBusy = false;
  state.escapeAction = null;
  state.escapeCode = "";
  state.escapeQuestionOpen = true;
  state.escapeAmbientBlocked = false;
  state.teacherLoginRequired = false;
  state.teacherSetupStep = 1;
  state.selectedGameMode = "";
  state.unitSearch = "";
  updateUrl("");
  setStatus();
  render();
}

async function joinRoom(event) {
  event.preventDefault();
  if (state.busy) return;
  const form = new FormData(event.currentTarget);
  const code = sanitizeCode(form.get("roomCode"));
  const nickname = String(form.get("nickname") || "").trim().replace(/\s+/g, " ");
  state.roomCode = code;
  state.joinNickname = nickname;
  if (code.length !== 6) {
    setStatus("방 번호 6자리를 확인해 주세요.", "error");
    document.querySelector("#room-code")?.focus();
    return;
  }
  if (!nickname) {
    setStatus("별명을 입력해 주세요.", "error");
    document.querySelector("#nickname")?.focus();
    return;
  }

  // A fullscreen request must remain inside the student's join gesture.
  if (kartJoinMode === "grammar_kart" && !document.fullscreenElement && !document.webkitFullscreenElement) {
    const target = document.documentElement;
    const request = target.requestFullscreen || target.webkitRequestFullscreen;
    if (request) { try { Promise.resolve(request.call(target)).catch(() => {}); } catch (_) {} }
  }
  state.busy = true;
  const submitButton = event.currentTarget.querySelector("button[type=\"submit\"]");
  if (submitButton) {
    submitButton.disabled = true;
    submitButton.textContent = "들어가는 중…";
  }
  setStatus("게임방을 확인하고 있어요…");
  try {
    let roomPreview = null;
    if (!kartJoinMode) {
      try {
        roomPreview = await roomApi.getRoomState(code);
      } catch (error) {
        if (error.status !== 404) throw error;
        const pictureResponse = await fetch(`/api/picture-word/rooms/${encodeURIComponent(code)}`, { credentials: "same-origin", cache: "no-store" });
        if (!pictureResponse.ok) throw error;
        const pictureRoom = await pictureResponse.json();
        if (pictureRoom.code !== code) throw error;
        try { sessionStorage.setItem("mg_picture_word_join", JSON.stringify({ code, name: nickname })); } catch (_) {}
        location.assign(`./picture-word/?room=${encodeURIComponent(code)}`);
        return;
      }
    }
    const selectedMode = kartJoinMode || roomPreview?.mode || roomPreview?.state?.mode;
    if (selectedMode === "grammar_kart" && kartJoinMode !== "grammar_kart") {
      kartJoinMode = "grammar_kart";
      document.querySelector("#kart-join-choice").hidden = false;
      paintKartJoinPreview();
      state.busy = false;
      setStatus("카트 디자인과 색상을 고른 뒤 참가해 주세요.");
      render();
      return;
    }
    setStatus("게임방을 찾고 있어요…");
    const joinOptions = selectedMode === "grammar_kart" ? { kartDesign: kartJoinDesign, kartColor: kartJoinColor }
      : CLASSROOM_GAME_MODES.has(selectedMode) ? { classroomPrepare: true } : {};
    const payload = await roomApi.joinRoom(code, nickname, joinOptions);
    state.roomCode = code;
    state.playerId = payload.playerId;
    state.resumeToken = payload.resumeToken;
    state.room = setRoomFromPayload(payload);
    if (!state.playerId || !state.resumeToken || !state.room) throw new ApiError("참가 정보를 받지 못했어요.", 500);
    saveStudentCredentials(state.playerId, state.resumeToken);
    updateUrl(code);
    state.busy = false;
    state.teacherLoginRequired = false;
    if (roomStatus(state.room) === "playing") setStatus();
    else if (roomStatus(state.room) === "finished") setStatus("게임 종료", "success");
    else setStatus("참가 완료! 선생님이 시작할 때까지 기다려 주세요.", "success");
    connectLiveRoom();
    render();
  } catch (error) {
    state.busy = false;
    setStatus(friendlyError(error), "error");
    render();
  }
}

async function createRoom(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const playStyle = String(form.get("playStyle") || "individual");
  const config = {
    grade: String(form.get("grade")),
    unitKey: String(form.get("unitKey")),
    mode: String(form.get("mode") || "score_race"),
    playStyle,
    ...(playStyle === "team" ? { teamCount: Number(form.get("teamCount") || 2) } : {}),
    durationSeconds: Number(form.get("durationSeconds")),
    ...(form.get("mode") === "grammar_kart" ? { kartLaps: Number(form.get("kartLaps") || 3) } : {}),
    questionCount: Number(form.get("questionCount")),
    allowLateJoin: form.get("allowLateJoin") === "on",
    shuffleQuestions: form.get("shuffleQuestions") === "on",
    allowSteal: form.get("allowSteal") === "on",
    allowScoreSwap: form.get("allowScoreSwap") === "on",
    ...(state.localSet ? {
      setTitle: state.localSet.title,
      customQuestions: state.localSet.questions,
    } : {}),
  };
  state.roomConfig = config;
  state.busy = true;
  render();
  setStatus("새 게임방을 만들고 있어요…");
  try {
    const payload = await roomApi.createRoom(config);
    state.roomCode = sanitizeCode(payload.code || payload.state?.code || payload.room?.code);
    state.room = setRoomFromPayload(payload);
    if (!state.roomCode || !state.room) throw new ApiError("방 정보를 받지 못했어요.", 500);
    state.busy = false;
    state.teacherLoginRequired = false;
    clearTeacherDraft();
    updateUrl(state.roomCode);
    setStatus("게임방을 만들었어요. 번호나 QR을 학생들에게 보여 주세요.", "success");
    connectLiveRoom();
    render();
  } catch (error) {
    state.busy = false;
    if (handleTeacherAuthError(error)) return;
    setStatus(friendlyError(error), "error");
    render();
  }
}

async function startRoom() {
  state.busy = true;
  render();
  setStatus("게임을 시작하고 있어요…");
  try {
    const payload = await roomApi.startRoom(state.roomCode);
    state.room = setRoomFromPayload(payload);
    state.busy = false;
    setStatus(Number(state.room?.startedAt || 0) > Date.now() ? "학생들의 게임 준비를 최대 20초 기다려요." : `${modeLabel()} 시작!`, "success");
    render();
  } catch (error) {
    state.busy = false;
    if (handleTeacherAuthError(error)) return;
    setStatus(friendlyError(error), "error");
    render();
  }
}

async function finishRoom() {
  if (!window.confirm("지금 게임을 종료하고 결과를 집계할까요?")) return;
  state.busy = true;
  render();
  try {
    const payload = await roomApi.finishRoom(state.roomCode);
    state.room = setRoomFromPayload(payload);
    state.busy = false;
    if (roomStatus() === "finished") resetConnection();
    await loadTeacherReport();
    setStatus("게임 결과를 집계했어요.", "success");
    render();
  } catch (error) {
    state.busy = false;
    if (handleTeacherAuthError(error)) return;
    setStatus(friendlyError(error), "error");
    render();
  }
}

function submitAnswer(event) {
  if (event.type === "submit") event.preventDefault();
  if (state.pendingQuestionKey || state.busy) return;
  const question = currentQuestion();
  const typed = isVerbFormInput(question);
  const answer = typed ? event.currentTarget.elements?.verbAnswer?.value.trim() : event.currentTarget.dataset.answer;
  if (typed && !answer) {
    event.currentTarget.elements?.verbAnswer?.focus();
    return;
  }
  const occurrenceIndex = questionOccurrenceIndex(question);
  const occurrenceKey = questionOccurrenceKey(question);
  if (!questionId(question) || occurrenceIndex === null || !occurrenceKey) {
    setStatus("문제 순서를 확인하지 못했어요. 잠시 뒤 다시 눌러 주세요.", "error");
    return;
  }
  state.chosenAnswer = answer;
  state.pendingQuestionKey = occurrenceKey;
  state.feedback = null;
  state.busy = true;
  render();
  try {
    state.socket?.send({
      type: "answer",
      questionId: questionId(question),
      occurrenceIndex,
      answer,
    });
    state.busy = false;
  } catch (error) {
    state.chosenAnswer = null;
    state.pendingQuestionKey = null;
    state.busy = false;
    setStatus(friendlyError(error), "error");
    render();
  }
}

async function loadTeacherReport() {
  try {
    state.report = await roomApi.getReport(state.roomCode);
    const reportRoom = state.report?.room || {};
    state.roomConfig = {
      grade: reportRoom.grade || state.roomConfig?.grade,
      unitKey: reportRoom.unitKey || reportRoom.unit_key || state.roomConfig?.unitKey,
      durationSeconds: Number(reportRoom.durationSeconds ?? reportRoom.duration_seconds ?? state.roomConfig?.durationSeconds ?? 0),
      questionCount: Number(reportRoom.questionCount ?? reportRoom.question_count ?? state.roomConfig?.questionCount ?? 0),
      allowLateJoin: reportRoom.allowLateJoin ?? reportRoom.allow_late_join ?? state.roomConfig?.allowLateJoin ?? true,
      shuffleQuestions: reportRoom.shuffleQuestions ?? reportRoom.shuffle_questions ?? state.roomConfig?.shuffleQuestions ?? true,
      playStyle: reportRoom.playStyle || reportRoom.play_style || state.roomConfig?.playStyle || "individual",
      teamCount: Number(reportRoom.teamCount ?? reportRoom.team_count ?? state.roomConfig?.teamCount ?? 0),
    };
  } catch (error) {
    if (handleTeacherAuthError(error)) return;
    setStatus(`게임은 종료됐지만 리포트를 불러오지 못했어요. ${friendlyError(error)}`, "error");
  }
}

async function restoreStudentSession() {
  if (state.roomCode.length !== 6) return false;
  const storedRoom = sessionStorage.getItem(SESSION_ROOM_CODE);
  if (storedRoom && storedRoom !== state.roomCode) return false;
  const storedId = sessionStorage.getItem(SESSION_PLAYER_ID);
  const storedToken = sessionStorage.getItem(SESSION_RESUME_TOKEN);
  if (!storedId || !storedToken) return false;

  state.role = "student";
  state.playerId = storedId;
  state.resumeToken = storedToken;
  state.view = "lobby";
  render();
  setStatus("게임방에 다시 연결하고 있어요…");
  try {
    const payload = await roomApi.getRoomState(state.roomCode, {
      role: "student",
      playerId: storedId,
      resumeToken: storedToken,
    });
    state.room = setRoomFromPayload(payload);
    if (roomStatus(state.room) === "playing") setStatus();
    else if (roomStatus(state.room) === "finished") setStatus("게임 종료", "success");
    else setStatus("게임방에 다시 연결했어요.", "success");
    connectLiveRoom();
    render();
    return true;
  } catch (error) {
    clearStudentCredentials();
    state.role = "student";
    state.room = null;
    setStatus(friendlyError(error), "error");
    render();
    return false;
  }
}

async function restoreTeacherIntent() {
  if (!initialTeacherIntent && !initialAuthError) return false;
  state.role = "teacher";
  state.view = "setup";
  state.teacherAuthLoading = true;
  render();
  const session = await loadTeacherSession({ quiet: true });
  removeAuthQuery();
  if (initialAuthError) setStatus(oauthErrorMessage(initialAuthError), "error");
  else if (session?.authenticated) setStatus("Google 교사 로그인 확인이 완료됐어요.", "success");
  render();
  return true;
}

function restoreStudentIntent() {
  if (!initialStudentIntent) return false;
  state.role = "student";
  state.view = "join";
  setStatus();
  render();
  window.setTimeout(() => document.querySelector(state.roomCode ? "#nickname" : "#room-code")?.focus(), 0);
  return true;
}

async function bootstrap() {
  if (await restoreTeacherIntent()) return;
  if (await restoreStudentSession()) return;
  if (restoreStudentIntent()) return;
  // Check teacher authentication only when the teacher enters their menu.
}

window.addEventListener("beforeunload", () => state.socket?.close());
window.addEventListener("keydown", handleMazeKeydown);
initResultPresentation();
render();
bootstrap();
