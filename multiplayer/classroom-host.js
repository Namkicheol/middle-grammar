const CHANNEL = "mg-classroom-v1";
const GAME_LABELS = {
  boss_battle: "문법 보스전", bubble_battle: "버블 배틀", tower_race: "타워 레이스",
  rangers_siege: "문법 레인저스", whack_race: "문법 두더지", sentence_blast: "블록 블라스트",
};

function escapeHtml(value) {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function safeQuestion(question) {
  if (!question) return null;
  const occurrenceIndex = Number(question.occurrenceIndex ?? question.occurrence_index);
  const id = question.id || question.questionId || question.question_id;
  if (!id || !Number.isInteger(occurrenceIndex) || occurrenceIndex < 0) return null;
  const opts = (question.opts || question.options || []).map((value) => String(value)).slice(0, 8);
  return {
    id: String(id),
    occurrenceIndex,
    eng: String(question.eng || question.prompt || question.text || ""),
    kor: String(question.kor || question.promptKor || ""),
    opts,
    ...(question.type === "input" && String(id).startsWith("g1_verb_forms_") ? { type: "input" } : {}),
    ...(question.level ? { level: String(question.level) } : {}),
    ...(question.image || question.imageUrl ? { image: String(question.image || question.imageUrl) } : {}),
  };
}

function localChildOrigin() {
  const url = new URL(location.origin);
  url.port = "8791";
  return url.origin;
}

export function classroomGameUrl(mode) {
  const routes = {
    boss_battle: "/game2/",
    bubble_battle: "/game/?mode=bubble",
    tower_race: "/tower/",
    rangers_siege: "/grammar-rangers/",
    whack_race: "/whack-grammar/",
    sentence_blast: "/sentence-blast/",
  };
  const origin = ["localhost", "127.0.0.1", "::1"].includes(location.hostname)
    ? localChildOrigin()
    : "https://middle-grammar.vercel.app";
  const url = new URL(routes[mode], origin);
  url.searchParams.set("classroom", "1");
  url.searchParams.set("parentOrigin", location.origin);
  return url;
}

export class ClassroomHost {
  constructor({ mount, mode, submitAnswer, retryConnection, leaveRoom, prepare, markReady, requestQuestion, sessionKey }) {
    this.mount = mount;
    this.mode = mode;
    this.submitAnswer = submitAnswer;
    this.retryConnection = retryConnection;
    this.leaveRoom = leaveRoom;
    this.connectionState = "connecting";
    this.prepare = prepare;
    this.markReady = markReady;
    this.requestQuestion = requestQuestion;
    this.sessionKey = String(sessionKey || "");
    this.bridgeReady = false;
    this.childReady = false;
    this.registered = false;
    this.registeredReady = false;
    this.questionRequestedAt = 0;
    this.started = false;
    this.loadStartedAt = Date.now();
    this.status = "waiting";
    this.url = classroomGameUrl(mode);
    this.childOrigin = this.url.origin;
    this.question = null;
    this.questionKey = "";
    this.pending = null;
    this.completedKeys = new Set();
    this.uncertainKeys = new Set();
    this.waitingQuestions = [];
    this.active = true;
    this.onMessage = this.onMessage.bind(this);
    window.addEventListener("message", this.onMessage);
    this.renderShell();
    this.clock = window.setInterval(() => {
      this.updateTimer();
      this.syncLaunch();
      this.requestWaitingQuestion();
    }, 250);
  }

  renderShell() {
    const title = escapeHtml(GAME_LABELS[this.mode] || "교실 게임");
    this.mount.innerHTML = `<section class="screen classroom-host" aria-label="${title}">
      <header class="classroom-hud"><div><small>교실 정답 점수</small><strong data-classroom-score>0점</strong></div><div><small>현재 순위</small><strong data-classroom-rank>-위</strong></div><div><small>남은 시간</small><strong data-classroom-time>0:00</strong></div><button class="game-sound-toggle in-game" type="button" data-game-sound-toggle aria-pressed="false">🔊 소리</button></header>
      <p class="classroom-score-note">게임 안의 점수와 교실 정답 점수는 별도예요.</p>
      <div class="classroom-frame-wrap classroom-loading"><iframe class="classroom-frame" title="${title} 교실 경기" src="${this.url.href}" allow="autoplay; fullscreen" referrerpolicy="strict-origin"></iframe>
        <div class="classroom-connection" data-classroom-connection>
          <div class="classroom-connection-card" role="status" aria-live="polite"><strong data-connection-title>게임 준비 중</strong><p data-connection-detail>게임 화면을 불러오고 있어요.</p><button type="button" data-connection-action hidden></button><button class="classroom-leave" type="button" data-classroom-leave>방 나가기</button></div>
        </div>
      </div>
      ${this.mode === "sentence_blast"
        ? '<aside class="blast-rivals" aria-label="내 주변 친구 점수"><strong>친구 점수</strong><ol data-classroom-ranks></ol></aside>'
        : '<details class="classroom-ranks"><summary>내 주변 순위</summary><ol data-classroom-ranks></ol></details>'}
    </section>`;
    this.iframe = this.mount.querySelector(".classroom-frame");
    this.mount.querySelector("[data-connection-action]")?.addEventListener?.("click", () => {
      if (this.connectionState === "rejected") this.leaveRoom?.();
      else if (!this.childReady && this.connectionState === "connected") this.reloadChild();
      else this.retryConnection?.();
    });
    this.mount.querySelector("[data-classroom-leave]")?.addEventListener?.("click", () => this.leaveRoom?.());
  }

  reloadChild() {
    this.bridgeReady = false;
    this.childReady = false;
    this.started = false;
    this.loadStartedAt = Date.now();
    this.waitingQuestions = [];
    this.questionRequestedAt = 0;
    this.iframe.src = this.url.href;
    this.syncLaunch();
  }

  nativeState() {
    try { return JSON.parse(sessionStorage.getItem("mg.classroom.native." + this.sessionKey) || "null"); }
    catch { return null; }
  }

  saveNativeState(value) {
    if (!this.sessionKey || this.mode !== "tower_race") return;
    try {
      const data = JSON.stringify(value);
      if (data && data.length <= 32768) sessionStorage.setItem("mg.classroom.native." + this.sessionKey, data);
    } catch {}
  }

  syncLaunch() {
    if (!this.active || !this.config) return;
    const connected = this.connectionState === "connected";
    if (connected && !this.registered && this.prepare) {
      try { this.prepare(); this.registered = true; } catch {}
    }
    if (connected && this.registered && this.childReady && !this.registeredReady && this.markReady) {
      try { this.markReady(); this.registeredReady = true; } catch {}
    }
    const canStart = connected && this.childReady && this.status === "playing" && Date.now() >= this.config.startedAt;
    if (canStart && !this.started) {
      this.started = true;
      this.post({ type: "config", value: { mode: this.mode, deadlineAt: this.config.deadlineAt,
        started: true, sessionKey: this.sessionKey, nativeState: this.nativeState() } });
    }
    const showGame = connected && this.started;
    const notice = this.mount.querySelector("[data-classroom-connection]");
    if (!notice) return;
    notice.hidden = showGame;
    if (this.iframe) {
      this.iframe.inert = !showGame;
      this.iframe.closest?.(".classroom-frame-wrap")?.classList.toggle("classroom-loading", !this.started);
    }
    if (showGame) return;
    const title = this.mount.querySelector("[data-connection-title]");
    const detail = this.mount.querySelector("[data-connection-detail]");
    const button = this.mount.querySelector("[data-connection-action]");
    const leave = this.mount.querySelector("[data-classroom-leave]");
    const terminal = ["exhausted", "rejected"].includes(this.connectionState);
    const loadingSlow = !this.childReady && Date.now() - this.loadStartedAt >= 12000;
    const identity = this.nickname ? `${this.nickname} · 방 ${this.roomCode}` : "";
    if (!connected) {
      title.textContent = this.connectionState === "rejected" ? "참가 정보가 만료됐어요" : terminal ? "연결이 끊겼어요" : "서버에 다시 연결 중";
      detail.textContent = this.connectionState === "rejected" ? "선생님에게 새 방 번호를 확인해 주세요." : "연결하면 같은 경기로 돌아와요. 시작된 경기 시간은 계속 진행돼요.";
      button.hidden = !terminal;
      button.textContent = this.connectionState === "rejected" ? "나가기" : "다시 연결";
    } else if (this.status === "waiting") {
      title.textContent = "선생님을 기다리는 중";
      detail.textContent = `${identity} · ${this.childReady ? "게임 준비 완료" : loadingSlow ? "게임 로딩이 지연되고 있어요." : "게임 준비 중"}`;
      button.hidden = !loadingSlow;
      button.textContent = "게임 다시 불러오기";
    } else {
      title.textContent = this.childReady ? "친구들의 게임 준비를 기다리는 중" : "게임 준비 중";
      detail.textContent = this.config.startedAt > Date.now()
        ? "공통 경기 시간이 시작되기 전까지 최대 20초 준비해요."
        : "경기가 이미 시작됐어요. 로딩이 끝나면 남은 시간부터 참여해요.";
      button.hidden = !loadingSlow;
      button.textContent = "게임 다시 불러오기";
    }
    if (leave) leave.hidden = this.connectionState === "rejected";
  }

  requestWaitingQuestion() {
    if (!this.waitingQuestions.length || !this.started || this.connectionState !== "connected" ||
      Date.now() - this.questionRequestedAt < 1500) return;
    this.questionRequestedAt = Date.now();
    try { this.requestQuestion?.(); } catch { this.questionRequestedAt = 0; }
  }

  post(message) {
    if (this.iframe?.contentWindow) this.iframe.contentWindow.postMessage({ channel: CHANNEL, ...message }, this.childOrigin);
  }

  respond(requestId, ok, value) {
    this.post({ type: "response", requestId, ok, ...(ok ? { value } : { error: String(value?.message || value || "요청 실패") }) });
  }

  onMessage(event) {
    if (!this.active || event.source !== this.iframe?.contentWindow || event.origin !== this.childOrigin) return;
    const message = event.data;
    if (!message || message.channel !== CHANNEL) return;
    if (message.type === "ready") {
      this.bridgeReady = true;
      this.post({ type: "connection", connected: this.connectionState === "connected" });
      this.post({ type: "config", value: { mode: this.mode, deadlineAt: 0, started: false, sessionKey: this.sessionKey } });
      this.syncLaunch();
    } else if (message.type === "prepared") {
      this.childReady = true;
      this.syncLaunch();
    } else if (message.type === "native-state") {
      this.saveNativeState(message.value);
    } else if (message.type === "get-question") {
      if (!this.requestQuestion && this.question) this.respond(message.requestId, true, this.question);
      else {
        this.waitingQuestions.push(message.requestId);
        this.requestWaitingQuestion();
      }
    } else if (message.type === "answer") {
      this.acceptAnswer(message);
    }
  }

  acceptAnswer(message) {
    const q = safeQuestion(message.question);
    const key = q ? `${q.occurrenceIndex}:${q.id}` : "";
    if (!this.active || !q || key !== this.questionKey) return this.respond(message.requestId, false, "STALE_QUESTION");
    if (this.connectionState && this.connectionState !== "connected") return this.respond(message.requestId, false, "연결을 확인하고 다시 제출해 주세요.");
    if (this.pending) return this.respond(message.requestId, false, "DUPLICATE_ANSWER");
    if (Number(this.config?.deadlineAt) && Date.now() >= Number(this.config.deadlineAt)) return this.respond(message.requestId, false, "DEADLINE_PASSED");
    const answer = message.answer === null ? "" : String(message.answer ?? "");
    this.pending = { requestId: message.requestId, key, question: q, answer, needsReconcile: false };
    try {
      this.submitAnswer(q, answer);
    } catch (error) {
      this.pending = null;
      this.respond(message.requestId, false, error);
    }
  }

  update({ question, deadlineAt, startedAt = 0, status = "playing", nickname = "", roomCode = "", score, rank, leaderboard, connected, lastAnswer }) {
    if (!this.active) return;
    this.config = { mode: this.mode, deadlineAt: Number(deadlineAt) || 0, startedAt: Number(startedAt) || 0 };
    this.status = status;
    this.nickname = nickname;
    this.roomCode = roomCode;
    if (lastAnswer) this.answerResult(lastAnswer);
    const next = safeQuestion(question);
    const nextKey = next ? `${next.occurrenceIndex}:${next.id}` : "";
    if (connected !== false && this.pending?.needsReconcile) {
      if (nextKey === this.pending.key) {
        const pending = this.pending;
        pending.needsReconcile = false;
        try {
          this.submitAnswer(pending.question, pending.answer, { reconcile: true });
        } catch (error) {
          this.pending = null;
          this.uncertainKeys.delete(pending.key);
          this.respond(pending.requestId, false, error);
        }
      } else if (nextKey && nextKey !== this.pending.key) {
        const pending = this.pending;
        this.pending = null;
        this.uncertainKeys.delete(pending.key);
        this.respond(pending.requestId, false, "STALE_QUESTION");
      }
    }
    if (nextKey && nextKey !== this.questionKey && !this.completedKeys.has(nextKey)) {
      this.question = next;
      this.questionKey = nextKey;
      this.questionRequestedAt = 0;
      if (!this.requestQuestion) for (const requestId of this.waitingQuestions.splice(0)) this.respond(requestId, true, next);
    } else if (!nextKey || this.completedKeys.has(nextKey) || this.uncertainKeys.has(nextKey)) {
      this.question = null;
    }
    this.mount.querySelector("[data-classroom-score]").textContent = `${Number(score || 0).toLocaleString()}점`;
    this.mount.querySelector("[data-classroom-rank]").textContent = rank ? `${rank}위` : "-위";
    this.updateTimer();
    const ranks = this.mount.querySelector("[data-classroom-ranks]");
    if (this.mode === "sentence_blast") {
      const rivals = (leaderboard || []).filter(entry => !entry.isSelf).sort((a, b) => a.rank - b.rank);
      ranks.innerHTML = rivals.map(entry => `<li><b>${Number(entry.rank)}위</b><span>${escapeHtml(entry.nickname || entry.name || "학생")}</span><strong>${Number(entry.score || 0).toLocaleString()}점</strong></li>`).join("")
        || '<li class="blast-rivals-empty">참가한 친구가 아직 없어요</li>';
    } else {
      ranks.innerHTML = (leaderboard || []).slice(0, 5).map((entry) => `<li><span>${escapeHtml(entry.name || entry.nickname || "학생")}</span><strong>${Number(entry.score || 0).toLocaleString()}점</strong></li>`).join("");
    }
    if (connected === false) this.connectionChanged(false);
    this.syncLaunch();
    this.requestWaitingQuestion();
  }

  questionReleased(question) {
    const next = safeQuestion(question);
    if (!next) return;
    const key = `${next.occurrenceIndex}:${next.id}`;
    if (this.completedKeys.has(key) || this.uncertainKeys.has(key)) return;
    this.question = next;
    this.questionKey = key;
    this.questionRequestedAt = 0;
    for (const id of this.waitingQuestions.splice(0)) this.respond(id, true, next);
  }

  setConnectionState(name) {
    if (!this.active) return;
    const previous = this.connectionState;
    this.connectionState = name;
    if (this.bridgeReady && previous !== name) this.post({ type: "connection", connected: name === "connected" });
    if (previous !== name && name !== "connected") {
      this.registered = false;
      this.registeredReady = false;
      this.questionRequestedAt = 0;
    }
    this.syncLaunch();
  }

  connectionChanged(connected) {
    if (connected || !this.pending) return;
    this.pending.needsReconcile = true;
    this.uncertainKeys.add(this.pending.key);
    if (this.questionKey === this.pending.key) this.question = null;
  }

  updateTimer() {
    const now = Date.now();
    const remaining = Math.max(0, Math.ceil((Number(this.config?.deadlineAt || 0) - Math.max(now, Number(this.config?.startedAt || 0))) / 1000));
    const timer = this.mount.querySelector("[data-classroom-time]");
    if (timer) timer.textContent = this.status === "waiting" ? "대기 중" : `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}`;
  }

  answerResult(result) {
    const occurrenceIndex = Number(result.occurrenceIndex ?? result.occurrence_index);
    const resultId = result.questionId || result.question_id || (this.pending && this.question?.id) || "";
    const resultKey = Number.isInteger(occurrenceIndex) && resultId ? `${occurrenceIndex}:${resultId}` : "";
    if (resultKey) {
      this.completedKeys.add(resultKey);
      this.uncertainKeys.delete(resultKey);
    }
    if (!this.pending || (resultKey && resultKey !== this.pending.key)) return;
    const pendingKey = this.pending.key;
    const requestId = this.pending.requestId;
    this.pending = null;
    this.completedKeys.add(pendingKey);
    this.uncertainKeys.delete(pendingKey);
    if (this.questionKey === pendingKey) this.question = null;
    this.respond(requestId, true, {
      correct: Boolean(result.correct ?? result.isCorrect),
      correctAnswer: String(result.correctAnswer ?? result.answer ?? ""),
      score: Number(result.score ?? result.totalScore ?? 0),
      scoreGain: Number(result.scoreGain ?? result.points ?? result.scoreDelta ?? 0),
      streak: Number(result.streak ?? 0),
      occurrenceIndex,
    });
  }

  finish() { this.post({ type: "finish" }); }
  destroy() { this.finish(); this.active = false; window.clearInterval(this.clock); window.removeEventListener("message", this.onMessage); this.iframe?.remove(); }
}

export { safeQuestion };
