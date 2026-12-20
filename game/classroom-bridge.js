(function installClassroomBridge() {
  const CHANNEL = "mg-classroom-v1";
  const params = new URLSearchParams(location.search);
  const enabled = params.get("classroom") === "1";
  let expectedParentOrigin = "";
  try {
    const candidate = new URL(params.get("parentOrigin") || "");
    const loopback = ["localhost", "127.0.0.1", "::1"].includes(candidate.hostname);
    const production = candidate.protocol === "https:" && candidate.hostname.endsWith(".workers.dev");
    if ((loopback && ["http:", "https:"].includes(candidate.protocol)) || production) expectedParentOrigin = candidate.origin;
  } catch {}

  let active = enabled && Boolean(expectedParentOrigin) && window.parent !== window;
  let config = null;
  let latestQuestion = null;
  let answeredKey = "";
  let answeringKey = "";
  let sequence = 0;
  const pending = new Map();
  const finishCallbacks = new Set();
  const connectionCallbacks = new Set();
  let connected = true;
  let resolveReady;
  let started = false;
  let markedReady = false;
  const ready = new Promise((resolve) => { resolveReady = resolve; });

  function post(message) {
    if (active) window.parent.postMessage({ channel: CHANNEL, ...message }, expectedParentOrigin);
  }

  function request(type, payload = {}) {
    if (!active) return Promise.reject(new Error("CLASSROOM_INACTIVE"));
    const requestId = `${Date.now()}-${++sequence}`;
    return new Promise((resolve, reject) => {
      pending.set(requestId, { resolve, reject });
      post({ type, requestId, ...payload });
    });
  }

  window.addEventListener("message", (event) => {
    if (!active || event.source !== window.parent || event.origin !== expectedParentOrigin) return;
    const message = event.data;
    if (!message || message.channel !== CHANNEL) return;
    if (message.type === "config") {
      config = Object.freeze({
        mode: String(message.value?.mode || ""),
        deadlineAt: Number(message.value?.deadlineAt || 0),
        sessionKey: String(message.value?.sessionKey || ""),
        nativeState: message.value?.nativeState ?? null,
      });
      if (message.value?.started !== false && !started) {
        started = true;
        resolveReady(config);
      }
    } else if (message.type === "connection") {
      connected = message.connected === true;
      for (const callback of connectionCallbacks) callback(connected);
    } else if (message.type === "response") {
      const waiter = pending.get(message.requestId);
      if (!waiter) return;
      pending.delete(message.requestId);
      if (message.ok) waiter.resolve(message.value);
      else waiter.reject(new Error(String(message.error || "CLASSROOM_REQUEST_FAILED")));
    } else if (message.type === "finish") {
      active = false;
      if (!started) resolveReady(config ?? { deadlineAt: 0 });
      for (const waiter of pending.values()) waiter.reject(new Error("CLASSROOM_FINISHED"));
      pending.clear();
      for (const callback of finishCallbacks) callback();
    }
  });

  async function getQuestion() {
    if (latestQuestion && `${latestQuestion.occurrenceIndex}:${latestQuestion.id}` !== answeredKey) return latestQuestion;
    latestQuestion = await request("get-question");
    return latestQuestion;
  }

  async function answer(question, selectedText) {
    const key = `${Number(question?.occurrenceIndex)}:${String(question?.id || "")}`;
    if (!question?.id || !Number.isInteger(Number(question?.occurrenceIndex))) throw new Error("INVALID_QUESTION");
    if (key === answeredKey || key === answeringKey) throw new Error("DUPLICATE_ANSWER");
    if (!active) throw new Error("CLASSROOM_INACTIVE");
    if (remainingMs() <= 0) throw new Error("DEADLINE_PASSED");
    answeringKey = key;
    try {
      const result = await request("answer", { question, answer: selectedText === null ? null : String(selectedText) });
      answeredKey = key;
      latestQuestion = null;
      return result;
    } catch (error) {
      latestQuestion = null;
      throw error;
    } finally {
      answeringKey = "";
    }
  }

  function remainingMs() { return config?.deadlineAt ? Math.max(0, config.deadlineAt - Date.now()) : 0; }
  function onFinish(callback) { finishCallbacks.add(callback); return () => finishCallbacks.delete(callback); }
  function onConnection(callback) {
    connectionCallbacks.add(callback);
    callback(connected);
    return () => connectionCallbacks.delete(callback);
  }

  function markReady() {
    if (!active || markedReady) return;
    markedReady = true;
    post({ type: "prepared" });
  }
  function saveNativeState(value) {
    if (active) post({ type: "native-state", value });
  }
  // Legacy child games signal after the full page has loaded. These three
  // games explicitly signal once their initial board/assets are usable.
  window.ClassroomMatch = { enabled: active, ready, getQuestion, answer, markReady, saveNativeState,
    isActive: () => active, remainingMs, onFinish, onConnection };
  if (active) {
    post({ type: "ready" });
    if (!["/game/", "/tower/", "/grammar-rangers/"].some(path => location.pathname?.endsWith(path))) {
      if (document.readyState === "complete") markReady();
      else window.addEventListener("load", markReady, { once: true });
    }
  }
  else resolveReady({ enabled: false, mode: "", deadlineAt: 0 });
})();
