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
  let connected = true;
  let activeQuestion = null;
  let gateAt = null;
  let laneChosen = false;
  let settledKey = '';
  let authoritativeDistance = 0;
  let authoritativeStock = {};
  const answerLanes = count => Array.from({length: count}, (_, i) => count === 1 ? 0 : -.66 + i * 1.32 / (count - 1));
  function selectedIndex(lane) {
    return answerLanes(activeQuestion?.opts?.length || 0).reduce((best, center, i, lanes) => Math.abs(lane - center) < Math.abs(lane - lanes[best]) ? i : best, 0);
  }
  let startedAt = 0;
  let sendAt = 0;
  let lastSentLane = 0;
  let finishedShown = false;
  let wasHit = false;
  let lastCueAt = 0;
  const fmt = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2,'0')}.${Math.floor((seconds % 1) * 10)}`;
  const send = message => window.parent.postMessage(message, origin);
  const audio = name => window.KartAudio?.play?.(name);
  function toast(message) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = message; $('toast-area').replaceChildren(t); setTimeout(() => t.remove(), 760); }
  function setConnected(value) {
    if (connected === value) return;
    connected = value;
    if (!connected) {
      race?.setSteer(0);
      race?.stop();
      toast('연결을 기다리는 중…');
    } else {
      race?.start();
    }
  }
  function renderQuestion(question) {
    if (!question) { questionKey = ''; activeQuestion = null; gateAt = null; race?.setAnswerGate(null); $('question').hidden = true; document.querySelector('.race-shell')?.classList.remove('question-active'); return; }
    const key = `${question.occurrenceIndex}:${question.id}`;
    if (settledKey === key) return;
    if (questionKey === key) {
      if (pending && connected && performance.now() - pendingAt > 3000) {
        pending = false;
        // A fresh authoritative state still exposes this occurrence; reopen it.
      } else return;
    }
    questionKey = key; activeQuestion = question; pending = false; questionUntil = performance.now() + 16000;
    const state = race.getState();
    const lapLength = window.GrammarKart.distance;
    const marks = [550, 1100, 1650];
    const nextIndex = question.occurrenceIndex + 1;
    const nextMark = Math.floor(nextIndex / marks.length) * lapLength + marks[nextIndex % marks.length];
    const lastSafeGate = Math.min(state.total - 20, nextMark - 40);
    const available = lastSafeGate - authoritativeDistance;
    const readingLength = (question.kor || '').length + (question.eng || '').length +
      (question.opts || []).reduce((length, option) => length + option.length, 0);
    const readingDistance = readingLength > 170 ? 400 : 340;
    gateAt = question.type === 'input' || available < 245 ? null : Math.min(lastSafeGate, authoritativeDistance + readingDistance);
    laneChosen = false;
    race.setAnswerGate(gateAt === null ? null : { at: gateAt, lanes: answerLanes(question.opts.length) });
    $('question').hidden = false; document.querySelector('.race-shell')?.classList.add('question-active');
    const box = $('question'); box.className = 'question'; box.replaceChildren();
    const head = document.createElement('div'); head.className = 'question-head';
    head.innerHTML = `<span>문제 ${question.occurrenceIndex + 1} · 아이템 기회</span><span class="question-timer">${gateAt === null ? '16초' : '게이트 접근 중'}</span>`;
    const kor = document.createElement('p'); kor.textContent = question.kor || '알맞은 답을 고르세요.';
    const eng = document.createElement('h2'); eng.textContent = question.eng || '';
    const choices = document.createElement('div'); choices.className = 'choices';
    if (question.type === 'input') {
      const form = document.createElement('form'); form.className = 'kart-answer-form'; const input = document.createElement('input'); input.placeholder = '답을 입력하세요'; input.setAttribute('aria-label', '정답 입력');
      const submit = document.createElement('button'); submit.type = 'submit'; submit.textContent = '제출';
      form.addEventListener('submit', e => { e.preventDefault(); if (input.value.trim()) choose(input.value); }); form.append(input, submit); choices.append(form);
    } else question.opts.forEach((choice, i) => {
      const button = document.createElement('button'); button.type = 'button'; button.setAttribute('aria-pressed', 'false'); button.textContent = `${i + 1}. ${choice}`;
      button.dataset.choice = choice;
      button.addEventListener('click', () => { window.KartAudio?.unlock?.(); window.KartAudio?.startMusic?.(); if (gateAt === null) choose(choice); else { laneChosen = true; race.setLaneTarget(answerLanes(question.opts.length)[i]); } }); choices.append(button);
    });
    const instruction = document.createElement('div');
    instruction.className = 'gate-instruction';
    instruction.textContent = question.type === 'input' ? '답을 입력하고 제출하세요.' :
      gateAt === null ? '남은 트랙이 짧아요. 답을 바로 선택하세요.' : '번호를 누르거나 좌우로 이동해 정답 차선을 선택하세요. 게이트를 통과하면 제출돼요.';
    box.append(head, kor, eng, choices, instruction);
    requestAnimationFrame(() => box.classList.toggle('has-overflow', box.scrollHeight > box.clientHeight + 1));
  }
  function choose(choice, timedOut = false) {
    if (pending || !connected || !questionKey || !race) return;
    pending = true; pendingAt = performance.now(); race.setAnswerGate(null); gateAt = null; window.KartAudio?.unlock?.(); window.KartAudio?.startMusic?.();
    const [index, ...id] = questionKey.split(':');
    send({ type: 'grammar-kart-answer-request', questionId: id.join(':'), occurrenceIndex: Number(index), answer: choice, timedOut });
    for (const b of document.querySelectorAll('.choices button')) b.disabled = true;
    const timer = document.querySelector('.question-timer'); if (timer) timer.textContent = '채점 중';
  }
  function updateDistance(distance, laps) {
    const lapLength = window.GrammarKart.distance;
    const total = lapLength * laps;
    const currentLap = Math.min(laps, Math.floor(distance / lapLength) + 1);
    $('meters').textContent = `${currentLap}/${laps}랩 · ${distance} / ${total} m`;
    $('bar').style.width = `${distance / total * 100}%`;
  }
  function sync(room) {
    if (!room || room.mode !== 'grammar_kart') return;
    const laps = room.kartLaps ?? 1;
    const me = room.self;
    if (!me?.kart) return;
    if (me.kart.hit && !wasHit && !me.kart.lastCue) { audio('hit'); toast(me.kart.slipping ? '🍌 미끄러짐!' : '🚀 미사일 피격!'); }
    wasHit = Boolean(me.kart.hit);
    if (!race) {
      race = window.GrammarKart.createRace({ canvas: $('track'), lesson: '', mode: 'multi', laps, playerId,
        kartDesign: me.kart.design, kartColor: me.kart.color,
        playerName: me.nickname || '나', onEvent: event => {
          if (['drift', 'offroad'].includes(event.kind)) audio('skid');
          if (event.kind === 'missile_hit') { audio('hit'); toast('🚀 미사일 피격!'); }
          if (event.kind === 'missile_block') { audio('item'); toast('🛡 방어 성공!'); }
        }, onProgress: state => {
          window.KartAudio?.setEngineSpeed?.(state.speed, state.boosted);
          $('speed').textContent = state.speed;
          updateDistance(state.distance, laps);
          $('time').textContent = fmt(Math.max(0, (Date.now() - startedAt) / 1000));
          const now = performance.now();
          if (questionKey && !pending && gateAt !== null) {
            const index = selectedIndex(state.lane);
            document.querySelectorAll('.choices button').forEach((button, i) => {
              button.classList.toggle('selected-lane', laneChosen && i === index);
              button.setAttribute('aria-pressed', String(laneChosen && i === index));
            });
            const timer = document.querySelector('.question-timer');
            if (timer) {
              const remaining = Math.max(0, gateAt - state.distance);
              const estimated = Math.ceil(remaining / Math.max(10, state.speed / 3.6));
              timer.textContent = `${Math.ceil(remaining)}m · 약 ${estimated}초`;
            }
            if (state.distance >= gateAt) choose(laneChosen ? activeQuestion.opts[index] : '', !laneChosen);
          } else if (questionKey && !pending) {
            const seconds = Math.max(0, Math.ceil((questionUntil - now) / 1000));
            const timer = document.querySelector('.question-timer'); if (timer && timer.textContent !== `${seconds}초`) timer.textContent = `${seconds}초`;
            if (!seconds) choose('', true);
          }
          if (!state.finished && (now - sendAt > 900 || (Math.abs(state.lane - lastSentLane) > 0.03 && now - sendAt > 220))) {
            sendAt = now; lastSentLane = state.lane;
            send({ type: 'grammar-kart-move', lane: state.lane });
          }
        }
      });
      if (connected) race.start();
      bindControls();
    }
    startedAt = room.startedAt || Date.now();
    authoritativeDistance = me.kart.distance; authoritativeStock = me.kart;
    race.setRemoteState(me.kart);
    race.setOpponents((room.leaderboard || []).filter(p => p.playerId !== playerId).map(p => ({
      id: p.playerId, name: p.nickname, distance: p.kart?.distance || 0, lane: p.kart?.lane || 0,
      design: p.kart?.design, kartColor: p.kart?.color, banana: p.kart?.banana, lastCue: p.kart?.lastCue, hit: p.kart?.hit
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
    $('speed').textContent = me.kart.speed;
    updateDistance(me.kart.distance, laps);
    $('place').textContent = `#${me.rank}`;
    $('item').textContent = me.kart.boostStock ? `부스터 ×${me.kart.boostStock}` : me.kart.charge >= 3 ? '부스터 준비' : `부스터 ${Math.round(me.kart.charge / 3 * 100)}%`;
    $('item').style.setProperty('--meter', `${Math.round(me.kart.charge / 3 * 100)}%`);
    $('item').classList.toggle('ready', me.kart.boostStock > 0 || me.kart.charge >= 3);
    $('item').disabled = !me.kart.boostStock && me.kart.charge < 3;
    $('weapon').textContent = me.kart.heldItem ? ({ banana: '바나나', missile: '미사일', shield: '방어막' }[me.kart.heldItem]) : '아이템 없음';
    $('weapon').disabled = !me.kart.heldItem;
    $('missile').textContent = `미사일 ${me.kart.missiles || 0}`; $('missile').disabled = !me.kart.missiles;
    $('shield').textContent = `방어막 ${me.kart.shields || 0}`; $('shield').disabled = !me.kart.shields;
    if (me.kart.finishedAt && !finishedShown) {
      finishedShown = true; questionKey = ''; pending = true;
      $('question').hidden = false; document.querySelector('.race-shell')?.classList.add('question-active');
      $('question').className = 'question waiting'; $('question').innerHTML = `<div><h2>🏁 결승선 통과! ${me.rank}위</h2><p>교사 화면에서 전체 순위를 확인하세요.</p></div>`;
      window.KartAudio?.stopMusic?.(); audio('finish'); send({ type: 'grammar-kart-finished' });
    } else if (!me.kart.finishedAt) renderQuestion(me.currentQuestion);
  }
  function bindControls() {
    const track = document.querySelector('.track-wrap');
    track.append($('left'), $('right'));
    track.parentNode.insertBefore($('question'), track);
    const questionObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { const box = $('question'); if (!box.hidden) box.classList.toggle('has-overflow', box.scrollHeight > box.clientHeight + 1); }) : null;
    questionObserver?.observe($('question'));
    window.addEventListener('pagehide', () => questionObserver?.disconnect(), { once: true });
    const missile = document.createElement('button'); missile.id='missile'; missile.className='control weapon'; missile.type='button'; missile.textContent='미사일 0'; missile.disabled=true;
    const shield = document.createElement('button'); shield.id='shield'; shield.className='control weapon'; shield.type='button'; shield.textContent='방어막 0'; shield.disabled=true;
    document.querySelector('.controls').append(missile, shield);
    const held = { left: false, right: false };
    const steer = () => {
      const direction = (held.right ? 1 : 0) - (held.left ? 1 : 0);
      if (direction && gateAt !== null) laneChosen = true;
      race.setSteer(direction);
    };
    for (const dir of ['left','right']) {
      const button = $(dir);
      button.addEventListener('pointerdown', e => { e.preventDefault(); button.setPointerCapture(e.pointerId); held[dir] = true; steer(); window.KartAudio?.unlock?.(); window.KartAudio?.startMusic?.(); });
      for (const name of ['pointerup','pointercancel','lostpointercapture']) button.addEventListener(name, () => { held[dir] = false; steer(); });
    }
    $('item').addEventListener('click', () => { window.KartAudio?.unlock?.(); send({ type: 'grammar-kart-item-request' }); });
    $('weapon').addEventListener('click', () => { window.KartAudio?.unlock?.(); send({ type: 'grammar-kart-weapon-request', weapon: authoritativeStock.heldItem }); });
    missile.addEventListener('click', () => { window.KartAudio?.unlock?.(); send({ type: 'grammar-kart-weapon-request', weapon: 'missile' }); });
    shield.addEventListener('click', () => { window.KartAudio?.unlock?.(); send({ type: 'grammar-kart-weapon-request', weapon: 'shield' }); });
    window.addEventListener('keydown', e => {
      if (e.target.closest?.('input, textarea, select, [contenteditable=true]')) return;
      if (['ArrowLeft','a','A'].includes(e.key)) { e.preventDefault(); held.left = true; steer(); }
      if (['ArrowRight','d','D'].includes(e.key)) { e.preventDefault(); held.right = true; steer(); }
      if ('1234'.includes(e.key) && e.key.length === 1) document.querySelectorAll('.choices button')[Number(e.key)-1]?.click();
      if (e.code === 'Space') { e.preventDefault(); $('item').click(); }
      if (e.key === 'x' || e.key === 'X') { e.preventDefault(); (missile.disabled ? shield.disabled ? $('weapon') : shield : missile).click(); }
    });
    window.addEventListener('blur', () => { held.left = held.right = false; steer(); });
    window.addEventListener('keyup', e => { if (['ArrowLeft','a','A'].includes(e.key)) held.left = false; if (['ArrowRight','d','D'].includes(e.key)) held.right = false; steer(); });
  }
  window.addEventListener('message', e => {
    if (e.origin !== origin || e.source !== window.parent) return;
    const data = e.data || {};
    if (data.type === 'grammar-kart-init') { playerId = data.playerId; if (typeof data.connected === 'boolean') setConnected(data.connected); sync(data.room); }
    if (data.type === 'grammar-kart-mute') window.KartAudio?.setMuted?.(Boolean(data.muted));
    if (data.type === 'grammar-kart-state') {
      if (typeof data.connected === 'boolean') setConnected(data.connected);
      sync(data.room);
    }
    if (data.type === 'grammar-kart-connection') setConnected(Boolean(data.connected));
    if (data.type === 'grammar-kart-answer-result') {
      const result = data.result || {};
      settledKey = `${result.occurrenceIndex}:${result.questionId}`;
      if (settledKey === questionKey) {
        pending = false; questionKey = ''; activeQuestion = null; gateAt = null; race?.setAnswerGate(null);
        $('question').hidden = true; document.querySelector('.race-shell')?.classList.remove('question-active');
      }
      audio(result.correct ? 'correct' : 'wrong');
      toast(result.correct ? `정답! ${({ boost: '부스터', missile: '미사일', shield: '방어막' })[result.reward] || '아이템'} 획득` : `정답: ${result.correctAnswer || '—'} · 계속 달려!`);
    }
    if (data.type === 'grammar-kart-event') {
      audio(data.kind === 'banana_hit' ? 'skid' : data.kind === 'missile' ? 'missile' : ['hit','contact'].includes(data.kind) ? 'hit' : data.kind === 'pad' ? 'boost' : 'item');
      toast(({ hit: '충돌! 속도 감소', pad: 'SPEED PAD!', banana: '🍌 바나나 설치!', missile: '🚀 미사일 발사!', shield: '🛡 방어막!', star: 'BOOST +1' })[data.kind] || 'ITEM!');
    }
    if (data.type === 'grammar-kart-error') {
      pending = false;
      if (activeQuestion && activeQuestion.type !== 'input' && gateAt === null) {
        // The server still controls whether this occurrence remains answerable.
        const question = activeQuestion;
        questionKey = '';
        renderQuestion(question);
      }
      for (const button of document.querySelectorAll('.choices button')) button.disabled = false;
      toast(data.message || '잠시 후 다시 시도해 주세요.');
    }
  });
  window.addEventListener('pagehide', () => { race?.destroy(); window.KartAudio?.destroy?.(); });
  send({ type: 'grammar-kart-ready' });
})();
