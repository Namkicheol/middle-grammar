(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const origin = (() => {
    try {
      const url = new URL(new URLSearchParams(location.search).get('parentOrigin'));
      return ['http:', 'https:'].includes(url.protocol) ? url.origin : location.origin;
    } catch (_) { return location.origin; }
  })();
  let race = null;
  let playerId = '';
  let questionKey = '';
  let questionUntil = 0;
  let pending = false;
  let pendingAt = 0;
  let connected = false;
  let activeQuestion = null;
  let gateAt = null;
  let laneChosen = false;
  let settledKey = '';
  let feedbackTimer = 0;
  let authoritativeDistance = 0;
  let authoritativeStock = {};
  let itemPendingUntil = 0;
  let cooldownUntil = 0;
  let startedAt = 0;
  let sendAt = 0;
  let lastSentLane = 0;
  let finishedShown = false;
  let wasHit = false;
  let lastCueAt = 0;
  let clearHeld = () => {};
  const labels = { banana: '바나나', missile: '미사일', shield: '방어막' };
  const fmt = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2,'0')}.${Math.floor((seconds % 1) * 10)}`;
  const send = message => window.parent.postMessage(message, origin);
  const audio = name => window.KartAudio?.play?.(name);
  const setText = (node, value) => { if (node.textContent !== value) node.textContent = value; };
  const choiceButtons = () => [...document.querySelectorAll('.choices button[data-choice]')];
  function unlock() { window.KartAudio?.unlock?.(); window.KartAudio?.startMusic?.(); }
  function toast(message, duration = 1300) {
    const t = document.createElement('div'); t.className = 'toast'; t.textContent = message;
    $('toast-area').replaceChildren(t); setTimeout(() => t.remove(), duration);
  }
  function updateControls() {
    const stock = authoritativeStock;
    const now = performance.now();
    const remaining = Math.ceil(Math.max(0, cooldownUntil - now) / 1000);
    const blocked = !connected || finishedShown || now < itemPendingUntil || remaining > 0;
    const options = [
      [$('item'), Boolean(stock.boostStock) || stock.charge >= 3],
      [$('weapon'), Boolean(stock.heldItem)],
      [$('missile'), Boolean(stock.missiles)], [$('shield'), Boolean(stock.shields)]
    ];
    for (const [button, available] of options) {
      button.disabled = blocked || !available;
      if (available && remaining) button.dataset.cooling = `${remaining}초 후 사용`;
      else delete button.dataset.cooling;
    }
    $('item').classList.toggle('ready', options[0][1] && !blocked);
    setText($('item-status'), remaining ? `아이템 대기 ${remaining}초` : now < itemPendingUntil ? '아이템 사용 중…' : '');
  }
  function requestItem(weapon) {
    updateControls();
    const button = weapon === undefined ? $('item') : weapon === authoritativeStock.heldItem ? $('weapon') : $(weapon);
    if (!button || button.disabled) return;
    if (weapon === 'missile') {
      const me = authoritativeDistance;
      if (!race.getState().standings.some(row => !row.me && row.distance > me && row.distance - me < 220)) {
        toast('앞차가 있을 때 발사할 수 있어요.'); return;
      }
    }
    unlock(); itemPendingUntil = performance.now() + 2200; updateControls();
    send(weapon === undefined ? { type: 'grammar-kart-item-request' } : { type: 'grammar-kart-weapon-request', weapon });
  }
  function setConnected(value) {
    if (connected === value) return;
    connected = value;
    if (!connected) {
      clearHeld(); race?.setSteer(0); race?.stop();
      itemPendingUntil = 0; toast('연결을 기다리는 중…');
    } else if (!finishedShown) race?.start();
    updateControls();
  }
  function hideQuestion() {
    $('question').hidden = true;
    document.querySelector('.race-shell')?.classList.remove('question-active');
  }
  function clearQuestion() {
    questionKey = ''; activeQuestion = null; gateAt = null; pending = false;
    race?.setGateQuestion(null); hideQuestion();
  }
  function renderQuestion(question) {
    if (!question) {
      if ((!pending || performance.now() - pendingAt > 3000) && !feedbackTimer) clearQuestion();
      return;
    }
    const key = `${question.occurrenceIndex}:${question.id}`;
    if (settledKey === key) return;
    if (questionKey === key) {
      // An authoritative snapshot can reconcile an answer whose acknowledgement was lost.
      if (pending && connected && performance.now() - pendingAt > 3000) {
        pending = false;
        if (gateAt === null || !race.retryGate()) { questionKey = ''; renderQuestion(question); }
      }
      return;
    }
    clearTimeout(feedbackTimer); feedbackTimer = 0;
    questionKey = key; activeQuestion = question; pending = false; questionUntil = performance.now() + 16000;
    const state = race.getState();
    const lapLength = window.GrammarKart.distance;
    const marks = window.GrammarKart.questionMarks;
    const nextIndex = question.occurrenceIndex + 1;
    const nextMark = Math.floor(nextIndex / marks.length) * lapLength + marks[nextIndex % marks.length];
    const lastSafeGate = Math.min(state.total - 20, nextMark - 40);
    const available = lastSafeGate - authoritativeDistance;
    const readingLength = (question.eng || '').length + (question.opts || []).join(' ').length;
    const readingDistance = readingLength > 170 ? 380 : 360;
    gateAt = question.type === 'input' || available < 100 || question.opts.length !== 4 ? null : Math.min(lastSafeGate, authoritativeDistance + readingDistance);
    laneChosen = false;
    race.setGateQuestion(gateAt === null ? null : question, question.occurrenceIndex, gateAt);
    const box = $('question'); box.hidden = false;
    document.querySelector('.race-shell')?.classList.add('question-active');
    box.className = readingLength > 170 ? 'question long-options' : 'question'; box.replaceChildren();
    const head = document.createElement('div'); head.className = 'question-head';
    const title = document.createElement('span'); title.textContent = `Q${question.occurrenceIndex + 1} · ${gateAt === null ? '답안 선택' : '보기를 고르면 레인 이동'}`;
    const timer = document.createElement('span'); timer.className = 'question-timer'; timer.textContent = gateAt === null ? '16초' : '판정선 접근 중';
    head.append(title, timer);
    const kor = document.createElement('p'); kor.textContent = question.kor || '알맞은 답을 고르세요.';
    const eng = document.createElement('h2'); eng.textContent = question.eng || '';
    const choices = document.createElement('div'); choices.className = 'choices';
    if (question.type === 'input') {
      const form = document.createElement('form'); form.className = 'kart-answer-form';
      const input = document.createElement('input'); input.placeholder = '답을 입력하세요'; input.setAttribute('aria-label', '정답 입력');
      const submit = document.createElement('button'); submit.type = 'submit'; submit.textContent = '제출';
      form.addEventListener('submit', e => { e.preventDefault(); if (input.value.trim()) choose(input.value); });
      form.append(input, submit); choices.append(form);
    } else question.opts.forEach((choice, i) => {
      const button = document.createElement('button'); button.type = 'button'; button.setAttribute('aria-pressed', 'false');
      button.textContent = `${'ABCD'[i]}. ${choice}`; button.dataset.choice = choice;
      button.addEventListener('click', () => {
        if (!connected || pending) return;
        unlock();
        if (gateAt === null) choose(choice);
        else { laneChosen = true; race.selectGateLane(i); }
      });
      choices.append(button);
    });
    box.append(head, kor, eng, choices);
    requestAnimationFrame(() => box.classList.toggle('has-overflow', box.scrollHeight > box.clientHeight + 1));
  }
  function choose(choice, timedOut = false) {
    if (pending || !connected || !questionKey || !activeQuestion || !race) return;
    pending = true; pendingAt = performance.now(); unlock();
    send({ type: 'grammar-kart-answer-request', questionId: activeQuestion.id, occurrenceIndex: activeQuestion.occurrenceIndex, answer: choice, timedOut });
    for (const b of document.querySelectorAll('.choices button')) b.disabled = true;
    const timer = document.querySelector('.question-timer'); if (timer) timer.textContent = '채점 중';
  }
  function updateDistance(distance, laps) {
    const lapLength = window.GrammarKart.distance;
    const total = lapLength * laps;
    const currentLap = Math.min(laps, Math.floor(distance / lapLength) + 1);
    setText($('lap'), `LAP ${currentLap} / ${laps}`);
    setText($('meters'), `${distance} / ${total} m`);
    $('bar').style.transform = `scaleX(${Math.min(1, distance / total)})`;
  }
  function onProgress(state, laps) {
    window.KartAudio?.setEngineSpeed?.(state.speed, state.boosted);
    setText($('speed'), String(state.speed)); updateDistance(state.distance, laps);
    setText($('time'), fmt(Math.max(0, (Date.now() - startedAt) / 1000)));
    updateControls();
    const now = performance.now();
    if (questionKey && !pending && gateAt !== null) {
      choiceButtons().forEach((button, i) => {
        const selected = laneChosen && i === state.answerLane;
        button.classList.toggle('lane-selected', selected);
        button.setAttribute('aria-pressed', String(selected));
      });
      const timer = document.querySelector('.question-timer');
      if (timer) setText(timer, `판정선까지 약 ${state.gateRemaining ?? 0}초 · 통과 시 판정`);
    } else if (questionKey && !pending) {
      const seconds = Math.max(0, Math.ceil((questionUntil - now) / 1000));
      const timer = document.querySelector('.question-timer'); if (timer) setText(timer, `${seconds}초`);
      if (!seconds) choose('', true);
    }
    if (!state.finished && connected && (now - sendAt > 850 || (Math.abs(state.lane - lastSentLane) > 0.03 && now - sendAt > 220))) {
      sendAt = now; lastSentLane = state.lane; send({ type: 'grammar-kart-move', lane: state.lane });
    }
  }
  function sync(room) {
    if (!room || room.mode !== 'grammar_kart') return;
    const laps = room.kartLaps ?? 1;
    const me = room.self;
    if (!me?.kart) return;
    startedAt = room.startedAt || Date.now();
    if (me.kart.hit && !wasHit && !me.kart.lastCue) { audio('hit'); toast(me.kart.slipping ? '🍌 미끄러짐!' : '🚀 미사일 피격!'); }
    wasHit = Boolean(me.kart.hit);
    if (!race) {
      race = window.GrammarKart.createRace({ canvas: $('track'), lesson: '', mode: 'multi', map: 'coastal', laps, playerId,
        kartDesign: me.kart.design, kartColor: me.kart.color, playerName: me.nickname || '나',
        onEvent: event => { if (['drift','offroad'].includes(event.kind)) audio('skid'); },
        onGateChoice: choice => choose(laneChosen ? choice : '', !laneChosen),
        onProgress: state => onProgress(state, laps)
      });
      bindControls();
    }
    authoritativeDistance = me.kart.distance; authoritativeStock = me.kart;
    const cooldown = Math.max(0, Number(me.kart.itemCooldownMs) || 0);
    cooldownUntil = performance.now() + cooldown;
    if (cooldown) itemPendingUntil = 0;
    race.setRemoteState(me.kart);
    race.setOpponents((room.leaderboard || []).map(p => ({
      id: p.playerId, name: p.nickname, distance: p.kart?.distance || 0, lane: p.kart?.lane || 0,
      design: p.kart?.design, kartColor: p.kart?.color, banana: p.kart?.banana, lastCue: p.kart?.lastCue,
      hit: p.kart?.hit, finished: Boolean(p.kart?.finishedAt)
    })));
    if (me.kart.lastCue) {
      race.playCue(me.kart.lastCue);
      if (me.kart.lastCue.at !== lastCueAt) {
        lastCueAt = me.kart.lastCue.at;
        const cue = me.kart.lastCue.kind;
        if (['banana_hit','contact'].includes(cue)) { audio(cue === 'banana_hit' ? 'skid' : 'hit'); toast(cue === 'banana_hit' ? '🍌 미끄러짐!' : '💥 카트 충돌!'); }
        else if (cue === 'shield_block' && me.kart.lastCue.blocked === undefined) { audio('item'); toast('🛡 방어 성공!'); }
      }
    }
    setText($('speed'), String(me.kart.speed)); updateDistance(me.kart.distance, laps);
    setText($('place'), `${me.rank} / ${room.participantCount || room.leaderboard?.length || 1}`);
    setText($('item'), me.kart.boostStock ? `부스터 ×${me.kart.boostStock}` : me.kart.charge >= 3 ? '부스터 준비' : `부스터 ${Math.round(me.kart.charge / 3 * 100)}%`);
    $('item').style.setProperty('--meter', `${Math.round(me.kart.charge / 3 * 100)}%`);
    setText($('weapon'), labels[me.kart.heldItem] || '아이템 없음');
    $('weapon').dataset.itemIcon = me.kart.heldItem === 'banana' ? '🍌' : me.kart.heldItem === 'missile' ? '🚀' : me.kart.heldItem === 'shield' ? '🛡' : '';
    setText($('missile'), `미사일 ${me.kart.missiles || 0}`); setText($('shield'), `방어막 ${me.kart.shields || 0}`);
    if (me.kart.finishedAt && !finishedShown) {
      finishedShown = true; clearTimeout(feedbackTimer); feedbackTimer = 0; clearQuestion();
      $('question').hidden = false; document.querySelector('.race-shell')?.classList.add('question-active');
      $('question').className = 'question waiting'; $('question').innerHTML = `<div><h2>결승선 통과! ${me.rank}위</h2><p>다른 학생의 경기 종료를 기다려 주세요.</p></div>`;
      race.stop(); clearHeld(); window.KartAudio?.stopMusic?.(); audio('finish'); send({ type: 'grammar-kart-finished' });
    } else if (!me.kart.finishedAt) { renderQuestion(me.currentQuestion); if (connected) race.start(); }
    updateControls();
  }
  function bindControls() {
    const box = $('question');
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { if (!box.hidden) box.classList.toggle('has-overflow', box.scrollHeight > box.clientHeight + 1); }) : null;
    observer?.observe(box); window.addEventListener('pagehide', () => observer?.disconnect(), { once: true });
    const held = { left: new Set(), right: new Set() };
    const steer = () => {
      const direction = Number(held.right.size > 0) - Number(held.left.size > 0);
      if (direction && gateAt !== null && !pending) laneChosen = true;
      race.setSteer(connected ? direction : 0);
    };
    clearHeld = () => { held.left.clear(); held.right.clear(); steer(); };
    for (const dir of ['left','right']) {
      const button = $(dir);
      button.addEventListener('pointerdown', e => {
        if (!connected) return; e.preventDefault();
        try { button.setPointerCapture(e.pointerId); } catch (_) {}
        held[dir].add(e.pointerId); steer(); unlock();
      });
      for (const name of ['pointerup','pointercancel','lostpointercapture']) button.addEventListener(name, e => { held[dir].delete(e.pointerId); steer(); });
      button.addEventListener('keydown', e => { if ([' ','Enter'].includes(e.key)) { e.preventDefault(); held[dir].add('button'); steer(); unlock(); } });
      button.addEventListener('keyup', e => { if ([' ','Enter'].includes(e.key)) { held[dir].delete('button'); steer(); } });
    }
    $('item').addEventListener('click', () => requestItem());
    $('weapon').addEventListener('click', () => { if (authoritativeStock.heldItem) requestItem(authoritativeStock.heldItem); });
    $('missile').addEventListener('click', () => requestItem('missile')); $('shield').addEventListener('click', () => requestItem('shield'));
    const directionForKey = key => ['ArrowLeft','a','A'].includes(key) ? 'left' : ['ArrowRight','d','D'].includes(key) ? 'right' : null;
    window.addEventListener('keydown', e => {
      if (!connected || e.target.closest?.('input, textarea, select, [contenteditable=true]')) return;
      const direction = directionForKey(e.key);
      if (direction) { e.preventDefault(); held[direction].add(e.key); steer(); }
      if (!e.repeat && '1234'.includes(e.key) && e.key.length === 1) choiceButtons()[Number(e.key)-1]?.click();
      if (!e.repeat && e.code === 'Space' && (!e.target.closest?.('button') || e.target.closest?.('.choices button'))) { e.preventDefault(); $('item').click(); }
      if (!e.repeat && (e.key === 'x' || e.key === 'X')) { e.preventDefault(); $('weapon').click(); }
    });
    window.addEventListener('keyup', e => { const direction = directionForKey(e.key); if (direction) { held[direction].delete(e.key); steer(); } });
    window.addEventListener('blur', clearHeld);
    document.addEventListener('visibilitychange', () => { if (document.hidden) clearHeld(); });
  }
  window.addEventListener('message', e => {
    if (e.origin !== origin || e.source !== window.parent) return;
    const data = e.data || {};
    if (data.type === 'grammar-kart-init') { playerId = data.playerId; if (typeof data.connected === 'boolean') setConnected(data.connected); sync(data.room); }
    if (data.type === 'grammar-kart-mute') window.KartAudio?.setMuted?.(Boolean(data.muted));
    if (data.type === 'grammar-kart-state') { if (typeof data.connected === 'boolean') setConnected(data.connected); sync(data.room); }
    if (data.type === 'grammar-kart-connection') setConnected(Boolean(data.connected));
    if (data.type === 'grammar-kart-answer-result') {
      const result = data.result || {};
      settledKey = `${result.occurrenceIndex}:${result.questionId}`;
      if (settledKey === questionKey) {
        const answer = result.correctAnswer || result.answer || '';
        const selected = choiceButtons().find(button => button.classList.contains('lane-selected'));
        for (const button of choiceButtons()) {
          button.disabled = true;
          if (button.dataset.choice === answer) button.classList.add('correct');
          else if (button === selected && !result.correct) button.classList.add('wrong');
        }
        const timer = document.querySelector('.question-timer'); if (timer) timer.textContent = result.correct ? '정답!' : `오답 · 정답 ${answer || '—'}`;
        const title = document.querySelector('.question-head span:first-child'); if (title) title.textContent = '판정 완료';
        pending = false; questionKey = ''; activeQuestion = null; gateAt = null; race?.setGateQuestion(null);
        clearTimeout(feedbackTimer); feedbackTimer = setTimeout(() => { feedbackTimer = 0; if (!questionKey && !finishedShown) hideQuestion(); }, 1800);
      }
      audio(result.correct ? 'correct' : 'wrong');
      toast(result.correct ? '정답! 아이템 보상 확인' : `정답: ${result.correctAnswer || '—'}`);
    }
    if (data.type === 'grammar-kart-event') {
      if (data.action === 'item' || data.action === 'weapon') itemPendingUntil = 0;
      if (!data.kind) return;
      audio(data.kind === 'banana_hit' ? 'skid' : data.kind === 'missile' ? 'missile' : ['hit','contact'].includes(data.kind) ? 'hit' : data.kind === 'pad' ? 'boost' : 'item');
      toast(({ hit: '충돌! 속도 감소', pad: 'SPEED PAD!', banana: '🍌 바나나 설치!', missile: '🚀 미사일 발사!', shield: '🛡 방어막!', star: 'BOOST +1' })[data.kind] || 'ITEM!');
    }
    if (data.type === 'grammar-kart-error') {
      if (data.code === 'KART_ITEM_NOT_READY') { itemPendingUntil = 0; updateControls(); }
      else if (data.code !== 'INVALID_KART_MOVE' && pending && activeQuestion) {
        // Let the next authoritative snapshot determine whether this answer is still needed.
        pendingAt = 0;
      }
      if (data.code !== 'INVALID_KART_MOVE') toast(data.message || '잠시 후 다시 시도해 주세요.', 1600);
    }
  });
  window.addEventListener('pagehide', () => { race?.destroy(); window.KartAudio?.destroy?.(); });
  send({ type: 'grammar-kart-ready' });
})();
