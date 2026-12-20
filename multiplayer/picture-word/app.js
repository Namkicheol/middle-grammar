import { initResultPresentation, playWinnerFanfare } from "../results.js?v=20261220";

const app = document.querySelector("#app");
const API = "/api/picture-word/rooms";
const STUDENT_SESSION = "mg_picture_word_student";
const JOIN_HANDOFF = "mg_picture_word_join";
const roomErrors = {
  ROOM_NOT_FOUND: "방을 찾을 수 없어요. 방 번호를 다시 확인해 주세요.",
  GAME_STARTED: "이미 시작한 게임이에요.",
  PLAYER_TOKEN_INVALID: "참가 정보가 만료됐어요. 선생님에게 새 방 번호를 확인해 주세요.",
  NO_PLAYERS: "학생이 한 명 이상 들어오면 시작할 수 있어요.",
  ROOM_FULL: "이 방의 참가 인원이 다 찼어요.",
  NAME_TAKEN: "이미 사용 중인 별명이에요. 다른 별명을 입력해 주세요.",
  INVALID_NAME: "한글, 영문, 숫자로 별명을 입력해 주세요.",
  NO_ATTEMPTS_LEFT: "이번 라운드의 제출 횟수를 모두 썼어요.",
  ROUND_NOT_ACTIVE: "이번 문제가 끝났어요.",
  STALE_ROUND: "문제가 바뀌었어요. 새 화면에서 다시 제출해 주세요.",
  DECK_UNAVAILABLE: "교실용 문제를 불러올 수 없어요.",
};
const workerOrigin = ["localhost", "127.0.0.1"].includes(location.hostname)
  ? "http://127.0.0.1:8787"
  : "https://middle-grammar-multiplayer.obangti.workers.dev";
const onWorker =
  location.hostname.endsWith("workers.dev") ||
  (["localhost", "127.0.0.1"].includes(location.hostname) &&
    location.port === "8787");
let mode = "",
  state = null,
  token = "",
  deck = [],
  solo = null,
  selected = [],
  busy = false,
  showAnswer = false,
  roomClockDelta = 0,
  poller = null,
  ticker = null,
  message = "",
  soloSeconds = 45;
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const LESSON_TIMES = { lesson: 30, "lesson-10": 60, "lesson-20": 120 };
const CLASSROOM_SEEN = "pw-classroom-seen";
const button = (label, action, cls = "") =>
  `<button type="button" class="button ${cls}" data-action="${action}">${label}</button>`;
function stopTimers() {
  clearInterval(poller);
  clearInterval(ticker);
  poller = ticker = null;
}
function readSession(key) {
  try {
    return JSON.parse(sessionStorage.getItem(key));
  } catch {
    return null;
  }
}
function clearSession(key) {
  try {
    sessionStorage.removeItem(key);
  } catch {}
}
function home() {
  globalThis.pictureWordMusic?.stop();
  stopTimers();
  mode = "";
  state = null;
  token = "";
  selected = [];
  showAnswer = false;
  message = "";
  app.innerHTML = `
    <section class="hero">
      <div>
        <h1 class="hero-title">그림 넷,<br><em>단어 하나.</em></h1>
        <p class="lead">네 그림이 가리키는 영어 단어를 맞혀 봐요.</p>
      </div>
      <div class="hero-art" role="img" aria-label="초록 사과, 고사리, 브로콜리, 초록 신호등"><span></span><span></span><span></span><span></span></div>
    </section>
    <div class="modes">
      <section class="card classroom-mode">
        <h2>함께 풀기</h2>
        <p>선생님이 알려 준 방 번호로 들어가요.</p>
        ${button("코드로 입장하기", "join-form", "orange")}
        ${button("선생님 방 만들기", "host-form", "ghost")}
      </section>
      <section class="card solo-mode">
        <h2>혼자 연습하기</h2>
        <p>원하는 단계를 골라 내 속도로 풀어요.</p>
        ${button("혼자 시작하기", "solo-stages")}
      </section>
    </div>`;
}
function formPage(kind) {
  if (!onWorker) {
    location.href =
      workerOrigin +
      "/multiplayer/picture-word/" +
      (kind === "join"
        ? location.search.includes("room=")
          ? location.search
          : "?join=1"
        : "?teacher=1");
    return;
  }
  message = "";
  if (kind === "join") {
    const code = new URLSearchParams(location.search).get("room") || "";
    const handoff = readSession(JOIN_HANDOFF);
    const name = handoff?.code === code ? handoff.name : "";
    if (handoff?.code === code) clearSession(JOIN_HANDOFF);
    app.innerHTML = `<div class="eyebrow">JOIN A ROOM</div><h1 class="section-title">친구들과 함께</h1><p class="sub">선생님이 알려 준 방 번호와 별명을 입력해요.</p><form id="join-form" class="card"><label class="field">방 번호<input name="code" required autocomplete="off" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" value="${esc(code)}" placeholder="숫자 6자리"></label><label class="field">별명<input name="name" required maxlength="20" autocomplete="nickname" value="${esc(name)}" placeholder="별명 입력"></label><div class="error hidden" id="form-error" role="alert"></div><button class="button orange">입장하기</button></form><button class="link-button" data-action="home">← 처음으로</button>`;
  } else {
    app.innerHTML = `<div class="eyebrow">HOST A GAME</div><h1 class="section-title">우리 반 게임 만들기</h1><p class="sub">수업에 맞는 방식을 골라 주세요.</p><form id="host-form" class="card"><label class="field">게임 방식<select name="gameMode"><option value="lesson">5분 수업 · 총 10문제</option><option value="lesson-10">10분 수업 · 총 10문제</option><option value="lesson-20">20분 수업 · 총 10문제</option><option value="lesson-custom">단계별 수업 · 시간 직접 선택</option><option value="mixed">전체 섞기</option><option value="level">고른 단계에서 3문제</option></select></label><p id="lesson-info">쉬운 문제부터 어려운 문제까지 10문제를 풀어요. <span id="lesson-duration">한 문제에 30초예요. </span>선생님이 다음 문제를 열어요.</p><label class="field hidden" id="level-field">단계 선택<select name="level">${Array.from({length:10}, (_, i) => `<option value="${i + 1}">${i + 1}단계</option>`).join("")}</select></label><div class="settings-grid hidden" id="round-settings"><label class="field" id="rounds-field">라운드 수<select name="rounds"><option>5</option><option>3</option><option>8</option><option>12</option><option>16</option><option>20</option></select></label><label class="field">문제당 시간<select name="roundSeconds"><option value="45">45초</option><option value="30">30초</option><option value="60">60초</option><option value="90">90초</option><option value="120">120초</option></select></label></div><label class="field">힌트 방식<select name="hintMode"><option value="manual">선생님이 직접 공개</option><option value="auto">일정 시간마다 자동 공개</option></select></label><label class="field hidden" id="interval-field">힌트 간격<select name="hintIntervalSeconds"><option value="10">10초</option><option value="5">5초</option><option value="15">15초</option><option value="20">20초</option></select></label><div class="error hidden" id="form-error"></div><button class="button orange">방 만들기</button></form><button class="link-button" data-action="home">← 처음으로</button>`;
  }
}
async function request(path = "", options = {}, teacher = false) {
  const headers = { "Content-Type": "application/json" };
  if (
    (teacher || (mode === "room" && state?.role === "teacher")) &&
    ["localhost", "127.0.0.1", "::1"].includes(location.hostname)
  )
    headers["X-Dev-Teacher-Email"] = "teacher@local.test";
  if (token && !teacher) headers.Authorization = `Bearer ${token}`;
  if (teacher) {
    const session = await fetch("/api/auth/session", {
      credentials: "same-origin",
      headers,
    }).then((r) => r.json());
    if (
      !session.authenticated &&
      !["localhost", "127.0.0.1", "::1"].includes(location.hostname)
    ) {
      location.href =
        "/api/auth/google/start?" +
        new URLSearchParams({
          returnTo: "/multiplayer/picture-word/?teacher=1",
        });
      throw new Error("교사 로그인 후 다시 시도해 주세요.");
    }
    if (session.csrfToken) headers["X-CSRF-Token"] = session.csrfToken;
  }
  const res = await fetch(API + path, {
    credentials: "same-origin",
    ...options,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(
      roomErrors[data.error] || "요청을 처리하지 못했어요. 다시 시도해 주세요.",
    );
    error.code = data.error;
    throw error;
  }
  return data;
}
function errorText(err) {
  const e = document.querySelector("#form-error");
  if (e) {
    e.textContent = err.message;
    e.classList.remove("hidden");
  } else {
    message = err.message;
    render();
  }
}
function roomPath(action = "") {
  return `/${encodeURIComponent(state.code)}${action ? "/" + action : ""}`;
}
function classroomSeen() {
  const saved = readSoloScores(CLASSROOM_SEEN);
  return Array.isArray(saved) ? saved : [];
}
function setRoomState(next) {
  const sound = globalThis.pictureWordMusic;
  const sameRoom = state?.code === next.code;
  if (next.phase === "round") {
    if (next.role === "teacher" && next.puzzle?.id && (!sameRoom || state.roundNumber !== next.roundNumber)) {
      const id = next.puzzle.id;
      try {
        const seen = classroomSeen().filter((item) => item !== id);
        localStorage.setItem(CLASSROOM_SEEN, JSON.stringify([...seen, id].slice(-1000)));
      } catch {}
    }
    sound?.start(`room-${next.code}`, next.settings.level || next.puzzle?.level || 1, next.role === "teacher" ? "teacher" : "student");
    if (sameRoom && state.roundNumber === next.roundNumber &&
        (next.puzzle?.hint?.length || 0) > (state.puzzle?.hint?.length || 0)) {
      sound?.feedback("hint");
    }
  } else if (next.phase === "finished") {
    if (sameRoom && state.phase !== "finished" && canPlayRoomFanfare(next)) {
      const delay = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 800;
      window.setTimeout(() => {
        if (!document.hidden && mode === "room" && state?.code === next.code && state.phase === "finished" && canPlayRoomFanfare(state))
          playWinnerFanfare().catch(() => {});
      }, delay);
    }
    sound?.stop();
  }
  state = next;
  roomClockDelta = Date.now() - next.serverNow;
}
function enterRoom(next) {
  setRoomState(next);
  mode = "room";
  selected = [];
  showAnswer = false;
  message = "";
  render();
  startPolling();
}
async function resumeStudent(code) {
  const session = readSession(STUDENT_SESSION);
  if (!onWorker || !/^\d{6}$/.test(code || "") || session?.code !== code || !session.token) {
    formPage("join");
    return;
  }
  if (busy) return;
  busy = true;
  token = session.token;
  app.innerHTML = '<section class="card"><p role="status">교실전에 다시 연결하는 중이에요.</p></section>';
  try {
    const next = await request("/" + encodeURIComponent(code));
    if (next.role !== "player") {
      const error = new Error(roomErrors.PLAYER_TOKEN_INVALID);
      error.code = "PLAYER_TOKEN_INVALID";
      throw error;
    }
    enterRoom(next);
  } catch (err) {
    token = "";
    if (err.code === "ROOM_NOT_FOUND" || err.code === "PLAYER_TOKEN_INVALID") {
      clearSession(STUDENT_SESSION);
      formPage("join");
      errorText(err);
    } else {
      app.innerHTML = `<section class="card"><p role="alert">교실전에 연결하지 못했어요. 연결을 확인하고 다시 시도해 주세요.</p>${button("다시 연결", "resume", "orange")}${button("처음으로", "home", "ghost")}</section>`;
    }
  } finally {
    busy = false;
  }
}
function startPolling() {
  clearInterval(poller);
  poller = setInterval(async () => {
    if (busy || !state) return;
    const previous = state;
    try {
      const fresh = await request(roomPath());
      if (mode !== "room" || busy || state !== previous) return;
      const changed =
        JSON.stringify({ ...fresh, serverNow: 0 }) !==
        JSON.stringify({ ...state, serverNow: 0 });
      if (fresh.roundNumber !== state.roundNumber) {
        selected = [];
        showAnswer = false;
      } else if (fresh.puzzle?.hint !== state.puzzle?.hint && fresh.puzzle) {
        applyHintToSelection(fresh.puzzle, fresh.puzzle.hint);
      }
      const focused = document.activeElement;
      const focusSelector = focused?.dataset?.action
        ? `[data-action="${focused.dataset.action}"]`
        : focused?.dataset?.letter !== undefined
          ? `[data-letter="${focused.dataset.letter}"]`
          : null;
      setRoomState(fresh);
      if (changed) {
        render();
        if (focusSelector)
          app.querySelector(focusSelector)?.focus({ preventScroll: true });
      }
    } catch (e) {
      if (mode !== "room" || busy || state !== previous) return;
      message = e.message;
      render();
    }
  }, 2000);
  clearInterval(ticker);
  ticker = setInterval(updateTimer, 250);
}
function updateTimer() {
  const el = document.querySelector("#timer");
  if (!el) return;
  const end = mode === "solo" ? solo.deadline : state.deadline + roomClockDelta;
  const untimed = mode === "solo" && solo.deadline === null;
  const seconds = untimed ? null : Math.max(0, Math.ceil((end - Date.now()) / 1000));
  el.textContent = untimed ? "시간 제한 없음" : `${seconds}초`;
  el.classList.toggle("urgent", !untimed && seconds <= 10);
  if (mode === "solo") {
    const hint = document.querySelector("#solo-hint");
    if (hint) {
      const wait = Math.max(0, Math.ceil((solo.nextHint - Date.now()) / 1000));
      const usedAll = solo.prefix.length >= deck[solo.index].answer.length - 1;
      hint.disabled = wait > 0 || usedAll;
      hint.textContent = usedAll ? "힌트 모두 사용" : wait > 0 ? `힌트까지 ${wait}초` : "힌트 보기";
    }
  }
  if (mode === "solo" && !untimed && seconds <= 0 && !solo.ended) {
    solo.ended = true;
    solo.won = false;
    render();
  }
}
function photos(p) {
  return `<div class="photo-grid" role="group" aria-label="공통 단어를 가리키는 그림 네 장">${[0, 1, 2, 3].map((i) => `<div class="photo" role="img" aria-label="${esc(p.clues?.[i] || `그림 ${i + 1}`)}" style="background-image:url('${esc(p.sheet)}')"></div>`).join("")}</div>`;
}
function reservedTiles(chars, prefix) {
  const reserved = [];
  for (const char of prefix) {
    const i = chars.findIndex(
      (c, index) =>
        c.toUpperCase() === char.toUpperCase() && !reserved.includes(index),
    );
    if (i >= 0) reserved.push(i);
  }
  return reserved;
}
function applyHintToSelection(puzzle, prefix) {
  const reserved = reservedTiles(Array.from(puzzle.letters), prefix);
  const availableSlots = (puzzle.length || puzzle.answer.length) - prefix.length;
  selected = selected.filter((index) => !reserved.includes(index)).slice(0, availableSlots);
}
function letters(p, prefix = "") {
  const chars = Array.from(p.letters || "");
  const reserved = reservedTiles(chars, prefix);
  const len = p.length || p.answer?.length || chars.length;
  return `<p class="prompt">그림 네 장의 공통 단어는?</p><div class="slots" aria-label="선택한 글자">${Array.from({ length: len }, (_, i) => `<span class="slot ${i < prefix.length ? "fixed" : ""}">${esc(i < prefix.length ? prefix[i] : chars[selected[i - prefix.length]] || "")}</span>`).join("")}</div><div class="letters">${chars.map((c, i) => `<button class="letter" type="button" data-letter="${i}" ${selected.includes(i) || reserved.includes(i) ? "disabled" : ""} aria-label="${esc(c)} 선택">${esc(c)}</button>`).join("")}</div><div class="tools"><button class="link-button" data-action="undo">한 글자 지우기</button><button class="link-button" data-action="clear">모두 지우기</button></div><div class="notice">${esc(message)}</div>${button("정답 제출", "submit", "orange")}`;
}
function leaderboard(list) {
  return `<ol class="score-list">${(list || []).map((p) => `<li><span>${esc(p.rank)}위 &nbsp; ${esc(p.name)}</span><b>${esc(p.score)}점</b></li>`).join("")}</ol>`;
}
function canPlayRoomFanfare(room) {
  if (!room?.leaderboard?.length) return false;
  try {
    const key = room.role === "teacher" ? "pw-music-main" : "pw-music-student";
    return localStorage.getItem(key) !== "off" &&
      localStorage.getItem("mg.multiplayer.soundMuted") !== "1" &&
      localStorage.getItem("mg.multiplayer.resultsMuted") !== "1";
  } catch { return false; }
}
function roomFinalResults(room) {
  const list = room.leaderboard || [];
  const groups = [1, 2, 3].map((rank) => ({ rank, players: list.filter((p) => p.rank === rank) }))
    .filter(({ players }) => players.length > 0);
  const own = room.me && list.find((p) => p.name === room.me.name);
  const champion = groups.find(({ rank }) => rank === 1);
  const runnersUp = groups.filter(({ rank }) => rank > 1);
  const winners = champion?.players || [];
  const runnerCards = runnersUp.map(({ rank, players }) => `
    <li class="pw-runner pw-runner-${rank}">
      <span>${players.length > 1 ? "공동 " : ""}${rank}위</span>
      <strong>${players.map((p) => esc(p.name)).join(" · ")}</strong>
      <b>${esc(players[0].score)}점</b>
    </li>`).join("");
  return `<section class="pw-winner-stage" aria-labelledby="pw-winner-title">
    <h1 id="pw-winner-title">사진 속 한 단어 시상식</h1>
    ${winners.length ? `<div class="pw-champion">
      <img class="pw-trophy" src="../assets/arena-v1/winner-trophy-v2.webp" alt="" width="180" height="190">
      <div class="pw-champion-record">
        <span>${winners.length > 1 ? "공동 우승" : "1위 우승"}</span>
        <strong>${winners.map((p) => esc(p.name)).join(" · ")}</strong>
        <b>${esc(winners[0].score)}<small>점</small></b>
      </div>
    </div>` : '<p>최종 점수가 없어요.</p>'}
    ${runnerCards ? `<ol class="pw-runners" aria-label="상위 순위">${runnerCards}</ol>` : ""}
    <p>${own ? `내 순위 ${esc(own.rank)}위 · ${esc(own.score)}점` : "모두 수고했어요!"}</p>
    ${canPlayRoomFanfare(room) ? button("팡파르 다시 듣기", "winner-fanfare", "ghost") : ""}
  </section>
  <section class="card pw-final-ranking"><h2>최종 순위</h2>${leaderboard(list)}</section>
  ${room.solution ? `<section class="card"><h3>마지막 문제 정답</h3><div class="answer">${esc(room.solution.answer)}</div><p>${esc(room.solution.meaning)}</p></section>` : ""}
  ${button("처음으로", "home", "ghost")}`;
}

function render() {
  if (mode === "solo") {
    renderSolo();
    return;
  }
  if (!state) return;
  const s = state,
    teacher = s.role === "teacher";
  let html = `<div class="eyebrow">${teacher ? "TEACHER ROOM" : "CLASSROOM GAME"}</div>`;
  if (s.phase === "lobby") {
    html += `<h1 class="section-title">${teacher ? "학생들을 기다려요" : "입장 완료!"}</h1><p class="sub">${teacher ? "학생들에게 이 코드를 알려 주세요." : "선생님이 게임을 시작하면 문제가 나타나요."}</p><div class="card"><span class="eyebrow">ROOM CODE</span><div class="room-code">${esc(s.code)}</div>${teacher ? `<button type="button" class="link-button" data-action="copy-link">입장 링크 복사</button>` : ""}<div class="people">${s.players.map((p) => `<span class="person">${esc(p.name)}</span>`).join("") || '<span class="sub">아직 입장한 학생이 없어요.</span>'}</div><p>${s.players.length}명 입장 · ${s.settings.rounds}라운드 · 문제당 ${s.settings.roundSeconds}초</p>${teacher ? button("게임 시작", "start", "orange") : ""}</div>`;
  } else if (s.phase === "round") {
    const p = s.puzzle;
    const progress = s.settings.lesson
      ? `${p.level}단계 · 10단계 중`
      : `${s.settings.level ? `${s.settings.level}단계 · ` : ""}${s.roundNumber} / ${s.settings.rounds}`;
    html += `<div class="meta"><span class="pill">${progress}</span><span id="timer" class="timer"></span></div>${photos(p)}`;
    if (teacher) {
      const hintButton = s.settings.hintMode === "manual"
        ? `<button type="button" class="button lime" data-action="hint" ${p.hint.length >= p.length - 1 ? "disabled" : ""}>첫 글자부터 하나 공개</button>`
        : "";
      html += `<p class="prompt">${s.solvedCount} / ${s.players.length}명 정답</p><div class="card"><h3>현재 공개된 힌트</h3><p>${esc(p.hint || "아직 공개된 글자가 없어요.")}</p>${hintButton}${s.settings.lesson ? "" : button("이번 문제 마치기", "end-round", "ghost")}${s.solution ? (showAnswer ? `<div class="answer">${esc(s.solution.answer)}</div><p>${esc(s.solution.meaning)}</p>` : button("정답 확인하기", "show-answer", "ghost")) : ""}</div>`;
    } else if (s.me?.solved) {
      const waiting = s.players.length - s.solvedCount;
      const next = waiting ? `아직 ${waiting}명이 풀고 있어요.` : "시간이 끝나면 정답을 공개해요.";
      html += `<div class="card"><h2>정답이에요! ✳</h2><p>${next}</p><b>현재 ${esc(s.me.score)}점</b></div>`;
    } else html += letters(p, p.hint || "");
  } else if (s.phase === "finished") {
    html += roomFinalResults(s);
  } else {
    html += `<h1 class="section-title">이번 라운드 정답</h1><p class="sub">네 그림의 공통 단어를 확인해요.</p><div class="card">${s.solution ? `<div class="eyebrow">THE WORD</div><div class="answer">${esc(s.solution.answer)}</div><p>${esc(s.solution.meaning)}</p>` : ""}<h3>현재 순위</h3>${leaderboard(s.leaderboard)}</div>${teacher ? button(s.roundNumber >= s.settings.rounds ? "최종 결과 보기" : "다음 문제", "next", "orange") : '<p class="hint-note">선생님이 다음 화면을 열 때까지 기다려 주세요.</p>'}`;
  }
  app.innerHTML =
    html +
    (message && (s.phase !== "round" || teacher || s.me?.solved)
      ? `<div class="notice" role="status">${esc(message)}</div>`
      : "");
  updateTimer();
}
const soloStageSize = 10;
const soloStageCount = 30;
const soloSeenByLevel = new Map();
const unsavedSoloLevels = new Set();
function readSoloScores(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || "{}") ?? {};
  } catch {
    return {};
  }
}
function soloBestKey() {
  return `picture-word-level30-best-${soloSeconds}`;
}
function soloStages() {
  globalThis.pictureWordMusic?.stop();
  stopTimers();
  mode = "solo-stages";
  const best = readSoloScores(soloBestKey());
  const previous = readSoloScores(`picture-word-best-${soloSeconds}`);
  const priorStages = readSoloScores(`picture-word-stage10-best-${soloSeconds}`);
  const pastTen = [1, 2, 3].filter((i) => Number.isInteger(priorStages[i])).map(
    (i) => `<li>${i}단계 · ${priorStages[i]} / 10</li>`
  ).join("");
  const history = Array.from({ length: 10 }, (_, i) => {
    const score = previous[i + 1];
    return Number.isInteger(score) && score >= 0 && score <= 3
      ? `<li>${i + 1}단계 · ${score} / 3</li>` : "";
  }).join("");
  const times = [[30, "30초"], [45, "45초"], [60, "60초"], [0, "시간 제한 없음"]];
  const options = times.map(([seconds, label]) =>
    `<option value="${seconds}" ${soloSeconds === seconds ? "selected" : ""}>${label}</option>`
  ).join("");
  const stages = Array.from({ length: soloStageCount }, (_, i) => {
    const level = i + 1;
    const score = Number.isInteger(best[level]) ? `<small>최고 ${best[level]} / ${soloStageSize}</small>` : "";
    return `<button type="button" class="stage" data-stage="${level}"><b>${level}단계</b>${score}</button>`;
  }).join("");
  app.innerHTML = `
    <h1 class="section-title">혼자 연습하기</h1>
    <p class="sub">한 판에 10문제예요. 같은 단계에 다시 도전하면 30문제를 모두 볼 때까지 새 문제가 나와요.</p>
    <label class="field">문제당 시간<select id="solo-seconds">${options}</select></label>
    <div class="stage-grid">${stages}</div>
    ${pastTen ? `<details><summary>이전 3단계 코스 기록</summary><ul>${pastTen}</ul></details>` : ""}
    ${history ? `<details><summary>이전 3문제 연습 기록</summary><ul>${history}</ul></details>` : ""}
    <button class="link-button" data-action="home">← 처음으로</button>`;
}
async function startSolo(level) {
  if (busy || level < 1 || level > soloStageCount) return;
  busy = true;
  globalThis.pictureWordMusic?.start(`solo-${level}`, level, "solo");
  try {
    const res = await fetch("solo-deck.json", { cache: "no-cache" });
    if (!res.ok) throw new Error();
    const all = await res.json();
    const pool = all.filter((p) => p.level === level);
    if (pool.length < soloStageSize) throw new Error();
    deck = Array(soloStageSize);
    mode = "solo";
    solo = { level, pool, index: 0, wins: 0, prefix: "", ended: false, won: false };
    selected = [];
    message = "";
    stopTimers();
    ticker = setInterval(updateTimer, 250);
    resetSoloRound();
  } catch {
    globalThis.pictureWordMusic?.stop();
    app.innerHTML = '<div class="error">문제를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.</div>' + button("단계 선택", "solo-stages", "ghost");
  } finally {
    busy = false;
  }
}
function saveSoloBest() {
  try {
    const best = readSoloScores(soloBestKey());
    best[solo.level] = Math.max(best[solo.level] || 0, solo.wins);
    localStorage.setItem(soloBestKey(), JSON.stringify(best));
  } catch {}
}
function renderSolo() {
  const p = deck[solo.index];
  if (solo.complete) {
    app.innerHTML = `<div class="eyebrow">PRACTICE COMPLETE</div><h1 class="section-title">${solo.level === soloStageCount ? "마지막 단계 완료!" : `${solo.level}단계 완료!`}</h1><p class="sub">10문제를 모두 풀었어요.</p><div class="card"><div class="eyebrow">YOUR SCORE</div><div class="answer">${solo.wins} / ${deck.length}</div><p>맞힌 문제</p></div>${solo.level < soloStageCount ? button("다음 단계 도전", "solo-next-stage", "orange") : ""}${button("이 단계 다시 하기", "solo-restart", "ghost")}${button("단계 선택", "solo-stages", "ghost")}`;
    return;
  }
  if (solo.loading || solo.imageError) {
    app.innerHTML = `<div class="meta"><span class="pill">${solo.level}단계 · ${solo.index + 1} / ${deck.length}</span><span class="timer">대기 중</span></div><div class="card" role="status"><h2>${solo.imageError ? "그림을 불러오지 못했어요." : "그림 준비 중…"}</h2><p>그림이 준비되면 제한시간이 시작돼요.</p></div>${solo.imageError ? button("그림 다시 불러오기", "solo-retry", "orange") : ""}${button("단계 선택", "solo-stages", "ghost")}`;
    return;
  }
  if (solo.ended) {
    app.innerHTML = `<div class="eyebrow">ROUND ${solo.index + 1} / ${deck.length}</div><h1 class="section-title">${solo.won ? "정답이에요! ✳" : "이번 단어는"}</h1><div class="card">${photos(p)}<div class="answer">${esc(p.answer)}</div><p>${esc(p.meaning)}</p></div>${button(solo.index === deck.length - 1 ? "결과 보기" : "다음 문제", "solo-next", "orange")}${!solo.won ? button("이 문제 다시 풀기", "solo-retry", "ghost") : ""}`;
    return;
  }
  app.innerHTML = `<div class="meta"><span class="pill">${solo.level}단계 · ${solo.index + 1} / ${deck.length}</span><span id="timer" class="timer"></span></div>${photos(p)}${letters(p, solo.prefix)}<p class="hint-note">10초마다 첫 글자 힌트 하나를 열 수 있어요.</p><button type="button" class="button ghost" data-action="solo-hint" id="solo-hint" ${Date.now() < solo.nextHint || solo.prefix.length >= p.answer.length - 1 ? "disabled" : ""}>힌트 보기</button>`;
  updateTimer();
}
function drawSoloPuzzle() {
  const { level, pool } = solo;
  const key = `picture-word-seen-${level}`;
  let seen = soloSeenByLevel.get(level) || new Set();
  try {
    const stored = !unsavedSoloLevels.has(level) && JSON.parse(localStorage.getItem(key) || "null");
    if (Array.isArray(stored)) seen = new Set(stored);
  } catch {}
  if (pool.every((p) => seen.has(p.id))) seen.clear();
  const inSession = new Set(deck.filter(Boolean).map((p) => p.id));
  const available = pool.filter((p) => !seen.has(p.id) && !inSession.has(p.id));
  const puzzle = available[Math.floor(Math.random() * available.length)];
  seen.add(puzzle.id);
  soloSeenByLevel.set(level, seen);
  try {
    localStorage.setItem(key, JSON.stringify([...seen]));
    unsavedSoloLevels.delete(level);
  } catch {
    unsavedSoloLevels.add(level);
  }
  return puzzle;
}
async function resetSoloRound() {
  if (!deck[solo.index]) deck[solo.index] = drawSoloPuzzle();
  const round = solo;
  const attempt = Symbol();
  round.imageAttempt = attempt;
  round.loading = true;
  round.imageError = false;
  round.deadline = null;
  round.nextHint = Infinity;
  solo.prefix = "";
  solo.ended = false;
  solo.won = false;
  selected = [];
  message = "";
  render();
  const image = new Image();
  image.src = deck[round.index].sheet;
  let timeout;
  try {
    await Promise.race([
      image.decode(),
      new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error("Image timeout")), 10000); }),
    ]);
    if (mode !== "solo" || solo !== round || round.imageAttempt !== attempt) return;
    round.deadline = soloSeconds ? Date.now() + soloSeconds * 1000 : null;
    round.nextHint = Date.now() + 10000;
  } catch {
    if (mode !== "solo" || solo !== round || round.imageAttempt !== attempt) return;
    round.imageError = true;
  } finally {
    clearTimeout(timeout);
    if (mode === "solo" && solo === round && round.imageAttempt === attempt) {
      round.loading = false;
      render();
    }
  }
}
app.addEventListener("change", (e) => {
  if (e.target.id === "solo-seconds") {
    soloSeconds = Number(e.target.value);
    soloStages();
    document.querySelector("#solo-seconds").focus({ preventScroll: true });
  }
  if (e.target.name === "gameMode") {
    const gameMode = e.target.value;
    const fixedTime = LESSON_TIMES[gameMode];
    const customLesson = gameMode === "lesson-custom";
    const lesson = Boolean(fixedTime) || customLesson;
    const level = gameMode === "level";
    document.querySelector("#lesson-info").classList.toggle("hidden", !lesson);
    document.querySelector("#lesson-duration").textContent = fixedTime ? `한 문제에 ${fixedTime}초예요. ` : "";
    document.querySelector("#level-field").classList.toggle("hidden", !level);
    document.querySelector("#round-settings").classList.toggle("hidden", Boolean(fixedTime));
    document.querySelector("#rounds-field").classList.toggle("hidden", level || lesson);
    if (customLesson) document.querySelector('[name="roundSeconds"]').value = "60";
  }
  if (e.target.name === "hintMode")
    document
      .querySelector("#interval-field")
      .classList.toggle("hidden", e.target.value !== "auto");
});
app.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (busy) return;
  busy = true;
  try {
    const data = Object.fromEntries(new FormData(e.target));
    if (e.target.id === "join-form") {
      globalThis.pictureWordMusic?.prepareStudentAudio();
      const out = await request(
        "/" + encodeURIComponent(data.code.trim().toUpperCase()) + "/join",
        { method: "POST", body: JSON.stringify({ name: data.name.trim() }) },
      );
      token = out.playerToken;
      const code = out.state.code;
      try {
        sessionStorage.setItem(STUDENT_SESSION, JSON.stringify({ code, token }));
      } catch {}
      history.replaceState(null, "", location.pathname + "?" + new URLSearchParams({ room: code }));
      enterRoom(out.state);
    } else if (e.target.id === "host-form") {
      const gameMode = data.gameMode;
      delete data.gameMode;
      const fixedTime = LESSON_TIMES[gameMode];
      if (fixedTime || gameMode === "lesson-custom") {
        data.lesson = true;
        data.lessonRoundSeconds = fixedTime || Number(data.roundSeconds);
        delete data.level;
      } else if (gameMode === "level") {
        data.level = Number(data.level);
        data.rounds = 3;
      } else delete data.level;
      data.seenPuzzleIds = classroomSeen();
      for (const k of ["rounds", "roundSeconds", "hintIntervalSeconds"])
        data[k] = Number(data[k]);
      enterRoom(await request(
        "",
        { method: "POST", body: JSON.stringify(data) },
        true,
      ));
    }
  } catch (err) {
    errorText(err);
  } finally {
    busy = false;
  }
});
app.addEventListener("click", async (e) => {
  const target = e.target.closest("[data-action],[data-letter],[data-stage]");
  if (!target) return;
  if (target.dataset.stage) { await startSolo(Number(target.dataset.stage)); return; }
  if (target.dataset.letter !== undefined) {
    const prefix = mode === "solo" ? solo.prefix : state.puzzle.hint || "";
    const p = mode === "solo" ? deck[solo.index] : state.puzzle;
    if (selected.length < (p.length || p.answer?.length) - prefix.length)
      selected.push(Number(target.dataset.letter));
    message = "";
    render();
    return;
  }
  const a = target.dataset.action;
  if (a === "resume") {
    await resumeStudent(new URLSearchParams(location.search).get("room"));
    return;
  }
  if (a === "home") {
    if (mode === "room" && state?.role === "player") clearSession(STUDENT_SESSION);
    history.replaceState(null, "", location.pathname);
    home();
    return;
  }
  if (a === "winner-fanfare") {
    if (canPlayRoomFanfare(state)) await playWinnerFanfare().catch(() => false);
    return;
  }
  if (a === "copy-link") {
    try {
      await navigator.clipboard.writeText(
        location.origin +
          location.pathname +
          "?room=" +
          encodeURIComponent(state.code),
      );
      message = "입장 링크를 복사했어요.";
    } catch {
      message = "방 코드를 학생들에게 알려 주세요.";
    }
    render();
    return;
  }
  if (a === "join-form" || a === "host-form") {
    formPage(a === "join-form" ? "join" : "host");
    return;
  }
  if (a === "solo-stages") {
    soloStages();
    return;
  }
  if (a === "solo-restart" || a === "solo-next-stage") {
    await startSolo(solo.level + (a === "solo-next-stage" ? 1 : 0));
    return;
  }
  if (a === "show-answer") {
    showAnswer = true;
    render();
    return;
  }
  if (a === "undo") {
    selected.pop();
    message = "";
    render();
    return;
  }
  if (a === "clear") {
    selected = [];
    message = "";
    render();
    return;
  }
  if (a === "solo-next") {
    if (solo.index === deck.length - 1) {
      globalThis.pictureWordMusic?.feedback("complete");
      globalThis.pictureWordMusic?.stop();
      solo.complete = true;
      saveSoloBest();
      render();
    } else {
      solo.index++;
      resetSoloRound();
    }
    return;
  }
  if (a === "solo-retry") {
    resetSoloRound();
    return;
  }
  if (a === "solo-hint") {
    if (Date.now() < solo.nextHint) {
      message = `${Math.ceil((solo.nextHint - Date.now()) / 1000)}초 후 힌트를 볼 수 있어요.`;
    } else if (solo.prefix.length < deck[solo.index].answer.length - 1) {
      solo.prefix = deck[solo.index].answer.slice(0, solo.prefix.length + 1);
      solo.nextHint = Date.now() + 10000;
      applyHintToSelection(deck[solo.index], solo.prefix);
      globalThis.pictureWordMusic?.feedback("hint");
      message = "";
    }
    render();
    return;
  }
  if (busy) return;
  busy = true;
  try {
    if (a === "submit") {
      const p = mode === "solo" ? deck[solo.index] : state.puzzle;
      const prefix = mode === "solo" ? solo.prefix : p.hint || "";
      const answer = prefix + selected.map((i) => p.letters[i]).join("");
      if (answer.length !== (p.length || p.answer.length)) {
        message = "빈칸을 모두 채워 주세요.";
        render();
      } else if (mode === "solo") {
        if (answer.toUpperCase() === p.answer.toUpperCase()) {
          solo.won = true;
          solo.ended = true;
          solo.wins++;
          globalThis.pictureWordMusic?.feedback("correct");
          message = "";
        } else {
          message = "아쉬워요! 다시 생각해 볼까요?";
          globalThis.pictureWordMusic?.feedback("wrong");
        }
        render();
      } else {
        const previousAttempts = state.me?.attempts;
        const next = await request(roomPath("guess"), {
          method: "POST",
          body: JSON.stringify({ answer, roundNumber: state.roundNumber }),
        });
        if (next.me?.attempts > previousAttempts) {
          globalThis.pictureWordMusic?.feedback(next.me.solved ? "correct" : "wrong");
        }
        setRoomState(next);
        message = state.me?.solved ? "" : "아쉬워요! 다시 생각해 볼까요?";
        selected = [];
        render();
      }
    } else if (["start", "hint", "next", "end-round"].includes(a)) {
      if (a === "start" && (state.settings.level || state.settings.lesson))
        globalThis.pictureWordMusic?.start(`room-${state.code}`, state.settings.level || 1, "teacher");
      showAnswer = false;
      setRoomState(await request(
        roomPath(a),
        {
          method: "POST",
          body: JSON.stringify({ roundNumber: state.roundNumber }),
        },
        true,
      ));
      selected = [];
      message = "";
      render();
    }
  } catch (err) {
    if (a === "start") globalThis.pictureWordMusic?.stop();
    errorText(err);
  } finally {
    busy = false;
  }
});
initResultPresentation();
home();
const initial = new URLSearchParams(location.search);
if (initial.has("room")) resumeStudent(initial.get("room"));
else if (initial.has("join")) formPage("join");
else if (initial.has("teacher")) formPage("host");
