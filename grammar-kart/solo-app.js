(function () {
  'use strict';
  const root = document.getElementById('kart-app');
  const app = { race: null, mode: 'solo', options: null };
  const heldItems = {
    banana: { label: '바나나', icon: '🍌', toast: 'BANANA DROP!' },
    missile: { label: '미사일', icon: '🚀', toast: 'MISSILE!' },
    shield: { label: '방어막', icon: '🛡️', toast: 'SHIELD!' },
    ice: { label: '빙결', icon: '❄️', toast: 'FREEZE!' },
    cannon: { label: '대포', icon: '💥', toast: 'CANNON!' },
    skyrocket: { label: '로켓 비행', icon: '🚀', toast: 'FLY!' }
  };
  const $ = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text != null) el.textContent = text; return el; };
  const fmt = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}.${Math.floor((seconds % 1) * 10)}`;
  const audio = (name) => window.KartAudio?.play?.(name);
  function tryFullscreen() {
    const element = document.documentElement;
    if (document.fullscreenElement || document.webkitFullscreenElement) return;
    const request = element.requestFullscreen || element.webkitRequestFullscreen;
    if (!request) return;
    try { Promise.resolve(request.call(element)).catch(() => {}); } catch (_) {}
  }
  const allLessons = Object.entries(typeof GAME_QUESTIONS !== 'undefined' ? GAME_QUESTIONS : {})
    .filter(([key, item]) => (/^g[12]-l\d+$/.test(key) || key === 'g1-verb-forms') && item.questions?.some(q => q.opts?.length === 4));
  let selectedLesson = allLessons[0]?.[0] || 'g1-l1';
  const maps = {
    coastal: { title: 'COASTAL CIRCUIT', name: '코스탈 서킷', detail: '항구와 등대' },
    hill: { title: 'HILL COURSE', name: '힐 코스', detail: '풍차와 언덕 마을' },
    neon: { title: 'NEON CITY', name: '네온 시티', detail: '네온 간판과 야경' },
    snow: { title: 'SNOW TRACK', name: '스노우 트랙', detail: '설산과 스키 리프트' },
    nyc: { title: 'NEW YORK', name: '뉴욕', detail: '브루클린 브리지 · 자유의 여신상' },
    seoul: { title: 'SEOUL', name: '서울', detail: '한강 다리 · N서울타워' },
    tokyo: { title: 'TOKYO', name: '도쿄', detail: '레인보우 브리지 · 도쿄 타워' }
  };
  let selectedMap = 'coastal';
  try { selectedMap = localStorage.getItem('grammar-kart-map') || selectedMap; } catch (_) {}
  if (!Object.hasOwn(maps, selectedMap)) selectedMap = 'coastal';
  let selectedLaps = 7;
  try { selectedLaps = Number(localStorage.getItem('grammar-kart-laps-v3') ?? localStorage.getItem('grammar-kart-laps-v2')) || 7; } catch (_) {}
  if (![5, 7, 9, 12, 15].includes(selectedLaps)) selectedLaps = 7;
  let selectedDesign = 'teal';
  let selectedColor = 'cyan';
  let soundMuted = false;
  try { selectedLesson = localStorage.getItem('grammar-kart-lesson') || selectedLesson; } catch (_) {}
  try { selectedDesign = localStorage.getItem('grammar-kart-solo-design-v2') || selectedDesign; } catch (_) {}

  if (!['teal','fox','robot','owl','raccoon','digger','penguin','frog','rabbit'].includes(selectedDesign)) selectedDesign = 'teal';
  if (!['cyan','coral','gold','violet','lime','pink'].includes(selectedColor)) selectedColor = 'cyan';
  try { soundMuted = localStorage.getItem('grammar-kart-muted') === '1'; } catch (_) {}
  window.KartAudio?.setMuted?.(soundMuted);

  function bestFor(lesson, map = 'coastal', laps = 3) { try { const scoped = localStorage.getItem(`grammar-kart-best-${map}-${lesson}-${laps}lap`); const legacy = laps === 1 ? localStorage.getItem(`grammar-kart-best-${map}-${lesson}`) ?? (map === 'coastal' ? localStorage.getItem(`grammar-kart-best-${lesson}`) : null) : null; return Number(scoped ?? legacy) || 0; } catch (_) { return 0; } }
  function saveBest(lesson, map, laps, seconds) { try { localStorage.setItem(`grammar-kart-best-${map}-${lesson}-${laps}lap`, String(seconds)); } catch (_) {} }
  function lessonProgress(lesson) {
    const ids = window.GrammarKart.getLessonQuestionIds(lesson);
    let saved = [];
    try { saved = JSON.parse(localStorage.getItem(`grammar-kart-seen-${lesson}`) || '[]'); } catch (_) {}
    return { ids, seen: new Set((Array.isArray(saved) ? saved : []).filter(id => ids.includes(id))) };
  }
  function saveLessonProgress(lesson, seen) {
    try { localStorage.setItem(`grammar-kart-seen-${lesson}`, JSON.stringify([...seen])); } catch (_) {}
  }
  function lessonLabel(lesson) { return GAME_QUESTIONS[lesson]?.label || '문법 그랑프리'; }
  function itemGuide() {
    const details = $('details', 'item-guide');
    const summary = $('summary', '', '아이템 설명');
    const panel = $('div', 'item-guide-panel');
    panel.setAttribute('role', 'region'); panel.setAttribute('aria-label', '레이스 아이템 설명');
    const header = $('div', 'item-guide-header');
    header.append($('h2', '', '아이템 안내'));
    const close = $('button', 'item-guide-close', '닫기'); close.type = 'button';
    close.addEventListener('click', () => { details.open = false; summary.focus(); });
    header.append(close); panel.append(header);
    const list = $('ul', '');
    [
      ['정답 보상', '정답을 맞히면 부스터·미사일·방어막 중 하나를 얻어요.'],
      ['🚀 로켓 비행', '드물게 상자에서 얻어요. 4초 동안 부스터보다 빠르게 날며 장애물을 넘어요.'],
      ['💥 대포', '앞차를 공격해요. 앞차가 없으면 소모되지 않아요.'],
      ['❄️ 빙결', '아이템 상자에서 얻어요. 앞차를 잠시 얼려 속도를 늦춰요. C 키나 빙결 버튼으로 사용해요.'],
      ['⚡ 부스터', '부스터 1개 또는 충전 3칸을 써서 6초 동안 가속해요. 버튼이나 스페이스바로 사용해요.'],
      ['🚀 미사일', '앞쪽 220m 안에 상대가 있을 때 발사해요. 대상이 없으면 소모되지 않아요.'],
      ['🛡 방어막', '5초 동안 코스 장애물과 상대가 놓은 바나나·미사일을 막아요.'],
      ['🍌 바나나', '사용하면 내 뒤에 놓여요. 같은 레인을 지나는 상대를 느리게 해요.'],
      ['⭐ 별 · 🪙 코인', '각각 충전 +1, 최대 3칸이에요. 코인은 점수가 아니에요.'],
      ['SPEED PAD', '밟으면 부스트가 1.6초 더 이어져요.'],
      ['❔ 상자', '손에 든 아이템이 없을 때 바나나·미사일·방어막·빙결·대포·희귀 로켓 중 하나를 줘요.']
    ].forEach(([name, explanation]) => {
      const row = $('li', ''); row.append($('strong', '', name), document.createTextNode(` · ${explanation}`)); list.append(row);
    });
    panel.append(list);
    details.append(summary, panel);
    summary.setAttribute('aria-label', '아이템 설명 열기 또는 닫기');
    details.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !details.open) return;
      event.preventDefault(); details.open = false; summary.focus();
    });
    return details;
  }
  function setRaceHint(container) {
    const keyboard = $('span', 'hint-keyboard', '자동 주행 · ← → 조향 · 1=A 2=B 3=C 4=D 레인 이동 · Space 부스터 · X 아이템 · C 빙결');
    const pickups = $('span', 'hint-pickups', '⭐/🪙 충전 +1 · PAD 부스트 +1.6초 · ? 아이템');
    container.replaceChildren(keyboard, pickups, itemGuide());
  }
  function setGarageHint(container) {
    const keyboard = $('span', 'garage-help-keyboard', '자동 주행 · ← → 조향 · 1=A 2=B 3=C 4=D 레인 이동 · Space 부스터 · X 아이템 · C 빙결');
    const pickups = $('span', 'garage-help-pickups', '⭐/🪙 충전 +1 · PAD +1.6초 · ? 아이템');
    container.replaceChildren(keyboard, pickups, itemGuide());
  }
  function bindSound() {
    const mast = root.querySelector('.mast');
    if (!mast) return;
    const button = $('button', 'sound', soundMuted ? '🔇 소리 켜기' : '🔊 소리 끄기');
    button.type = 'button'; button.setAttribute('aria-pressed', String(!soundMuted));
    button.addEventListener('click', () => {
      soundMuted = !soundMuted;
      window.KartAudio?.setMuted?.(soundMuted);
      if (!soundMuted && app.race) { window.KartAudio?.unlock?.(); window.KartAudio?.startMusic?.(); }
      try { localStorage.setItem('grammar-kart-muted', soundMuted ? '1' : '0'); } catch (_) {}
      button.textContent = soundMuted ? '🔇 소리 켜기' : '🔊 소리 끄기';
      button.setAttribute('aria-pressed', String(!soundMuted));
    });
    mast.insertBefore(button, mast.lastElementChild);
  }
  function shell(inner) { root.innerHTML = `<div class="shell"><header class="mast"><div class="brand">GRAMMAR <b>GP</b></div><a class="back" href="../game/">게임 허브 ↗</a></header>${inner}</div>`; }
  function showMenu() {
    app.race?.destroy(); app.race = null;
    window.KartAudio?.stopMusic?.();
    shell(`<main class="garage"><section class="showroom" aria-label="선택한 카트 전시"><div class="showroom-label">GRAMMAR GRAND PRIX <span>COASTAL CIRCUIT</span></div><canvas id="showcase" width="512" height="512" aria-label="선택한 카트"></canvas><div class="showroom-caption">내 카트를 골라 출발!</div></section><div class="garage-design"><span class="setup-step">① 캐릭터 고르기<br><small>카드를 누르세요 <i class="step-arrow" aria-hidden="true"></i></small></span><div class="design-options" id="design-options"><button type="button" data-design="teal"><canvas width="100" height="100" aria-hidden="true"></canvas>SPRINT</button><button type="button" data-design="fox"><canvas width="100" height="100" aria-hidden="true"></canvas>FOX</button><button type="button" data-design="robot"><canvas width="100" height="100" aria-hidden="true"></canvas>ROBO</button><button type="button" data-design="owl"><canvas width="100" height="100" aria-hidden="true"></canvas>OWL</button><button type="button" data-design="raccoon"><canvas width="100" height="100" aria-hidden="true"></canvas>RACCOON</button><button type="button" data-design="digger"><canvas width="100" height="100" aria-hidden="true"></canvas>DIGGY</button><button type="button" data-design="penguin"><canvas width="100" height="100" aria-hidden="true"></canvas>PENGU</button><button type="button" data-design="frog"><canvas width="100" height="100" aria-hidden="true"></canvas>FROG</button><button type="button" data-design="rabbit"><canvas width="100" height="100" aria-hidden="true"></canvas>BUNNY</button></div></div><section class="garage-panel"><div class="eyebrow">RACE SETUP</div><h1>출발 준비</h1><label>레이스 문법 단원<select id="lesson-select"></select></label><div class="map-selection"><span class="custom-label setup-step">② 맵 고르기 ↓</span><div class="map-cards" role="group" aria-label="맵 선택">${Object.entries(maps).map(([key, map]) => `<button type="button" data-map="${key}"><strong>${map.name}</strong><small>${map.detail}</small></button>`).join('')}</div></div><div class="lap-selection"><span class="custom-label setup-step">③ 랩 수 선택 ↓</span><div role="group" aria-label="랩 수"><button type="button" data-laps="5">5랩 <small>15문제 · 9.0km</small></button><button type="button" data-laps="7">7랩 <small>기본 · 21문제 · 12.6km</small></button><button type="button" data-laps="9">9랩 <small>27문제 · 16.2km</small></button><button type="button" data-laps="12">12랩 <small>최대 36문제 · 21.6km</small></button><button type="button" data-laps="15">15랩 <small>최대 45문제 · 27.0km</small></button></div></div><div class="garage-paint"><div><span class="custom-label">색상 선택</span><div class="color-options" id="color-options"><button type="button" data-color="cyan" aria-label="블루"></button><button type="button" data-color="coral" aria-label="코랄"></button><button type="button" data-color="gold" aria-label="골드"></button><button type="button" data-color="violet" aria-label="보라"></button><button type="button" data-color="lime" aria-label="라임"></button><button type="button" data-color="pink" aria-label="핑크"></button></div></div></div><button class="primary" id="solo-start">혼자 달리기 ▶</button><a class="secondary multi-link" href="../multiplayer/">친구와 달리기 ▶</a><div class="best" id="best-time"></div><div class="garage-help"></div></section></main>`);
    setGarageHint(root.querySelector('.garage-help'));
    bindSound();
    const select = document.getElementById('lesson-select');
    for (const [key, item] of allLessons) { const opt = new Option(item.label, key); select.add(opt); }
    if (allLessons.some(([key]) => key === selectedLesson)) select.value = selectedLesson;
    const updateBest = () => { const best = bestFor(select.value, selectedMap, selectedLaps); document.getElementById('best-time').textContent = best ? `🏆 ${selectedLaps}랩 최고 기록 ${fmt(best)}` : `🏆 ${selectedLaps}랩 첫 기록에 도전!`; };
    const updateSelections = () => {
      root.querySelectorAll('[data-map]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.map === selectedMap)));
      root.querySelectorAll('[data-laps]').forEach(button => button.setAttribute('aria-pressed', String(Number(button.dataset.laps) === selectedLaps)));
      root.querySelector('.showroom-label span').textContent = maps[selectedMap].title;
      updateBest();
    };
    root.querySelectorAll('[data-map]').forEach(button => button.addEventListener('click', () => { selectedMap = button.dataset.map; try { localStorage.setItem('grammar-kart-map', selectedMap); } catch (_) {} updateSelections(); }));
    root.querySelectorAll('[data-laps]').forEach(button => button.addEventListener('click', () => { selectedLaps = Number(button.dataset.laps); try { localStorage.setItem('grammar-kart-laps-v3', String(selectedLaps)); } catch (_) {} updateSelections(); }));
    updateSelections();
    updateBest();
    select.addEventListener('change', () => { selectedLesson = select.value; try { localStorage.setItem('grammar-kart-lesson', selectedLesson); } catch (_) {} updateBest(); });
    const updateKart = () => {
      root.querySelectorAll('[data-design]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.design === selectedDesign)));
      root.querySelectorAll('[data-color]').forEach(b => { b.disabled = true; b.setAttribute('aria-pressed', String(b.dataset.color === selectedColor)); });
      root.querySelectorAll('[data-design] canvas').forEach(canvas => window.GrammarKart.paintShowcase(canvas, canvas.parentElement.dataset.design, 'cyan'));
      window.GrammarKart.paintShowcase(document.getElementById('showcase'), selectedDesign, selectedColor);
      root.querySelector('.showroom-caption').textContent = `선택한 캐릭터: ${root.querySelector(`[data-design="${selectedDesign}"]`).textContent.trim()} ✓`;
      try { localStorage.setItem('grammar-kart-solo-design-v2', selectedDesign); } catch (_) {}
    };
    root.querySelectorAll('[data-design]').forEach(b => b.addEventListener('click', () => { selectedDesign = b.dataset.design; updateKart(); }));
    root.querySelectorAll('[data-color]').forEach(b => b.addEventListener('click', () => { selectedColor = b.dataset.color; updateKart(); }));
    updateKart();
    document.getElementById('solo-start').addEventListener('click', () => {
      tryFullscreen(); window.KartAudio?.unlock?.(); window.KartAudio?.startMusic?.();
      startRace({ mode: 'solo', lesson: select.value, playerName: '나', kartDesign: selectedDesign, kartColor: selectedColor, map: selectedMap, laps: selectedLaps });
    });
  }
  function startRace(options) {
    app.race?.destroy();
    app.options = options; app.mode = options.mode || 'solo';
    const lesson = options.lesson || selectedLesson;
    const progress = lessonProgress(lesson);
    let answeredThisRace = 0;
    let completedCycle = false;
    const questionLimit = Math.min((options.laps || 7) * 3, progress.ids.length);
    const updateQuestionProgress = () => { const node = document.getElementById('question-progress'); if (node) node.textContent = `이번 판 ${answeredThisRace}/${questionLimit} · ${completedCycle ? "단원 한 바퀴 완료 · 새 순환" : "단원"} ${progress.seen.size}/${progress.ids.length}`; };
    root.innerHTML = `<div class="shell race-shell"><header class="mast"><div class="brand">GRAMMAR <b>GP</b></div><button class="back" id="leave" type="button">← 나가기</button></header><main><div class="race-top"><div class="race-title">${maps[options.map]?.title || maps.coastal.title}<small id="lesson-label"></small><small id="question-progress"></small></div><div class="speed"><span id="speed">0</span><small>KM/H</small></div><div class="place" id="place">1ST</div></div><div class="track-wrap"><canvas id="track" aria-label="문법 레이싱 트랙"></canvas><div class="race-hud"><div class="hud-card">⏱ RACE TIME<strong id="time">0:00.0</strong></div><div class="hud-card">🏁 <span id="lap">LAP 1 / ${options.laps || 7}</span><strong id="meters">0 / ${GrammarKart.distance * (options.laps || 7)} m</strong></div></div><div class="map-widget"><button type="button" id="map-toggle" aria-expanded="true" aria-controls="minimap">미니맵 닫기</button><div id="minimap" class="minimap" role="img" aria-label="코스와 현재 위치"><svg viewBox="0 0 120 180" aria-hidden="true"><path id="map-road"/><path id="map-line"/><circle id="map-start" r="3"/><circle id="map-finish" r="3"/><circle id="map-player" r="5"/></svg><span>출발 → 도착</span></div></div><div id="toast-area" aria-live="polite"></div></div><div class="progress" aria-label="트랙 진행률"><i id="bar"></i></div><div class="race-bottom"><section class="question waiting" id="question" aria-live="polite"><div><div class="question-head">ITEM CHANCE</div><h2>레이스가 시작됩니다!</h2><p>정답으로 아이템을 얻어 원하는 순간 사용하세요.</p></div></section><div class="controls"><button type="button" class="control" id="left" aria-label="왼쪽으로 조향">◀</button><button type="button" class="control" id="right" aria-label="오른쪽으로 조향">▶</button><button type="button" class="control item" id="item">⚡ 0%</button><button type="button" class="control weapon" id="weapon" disabled>아이템 없음</button></div></div><div class="hint"></div></main></div>`;
    setRaceHint(root.querySelector('.hint'));
    updateQuestionProgress();
    const mapToggle = document.getElementById('map-toggle'), minimap = document.getElementById('minimap');
    const mapPoint = distance => ({ x: 60 + GrammarKart.courseCenter(options.map, distance) * .35, y: 165 - distance / GrammarKart.distance * 150 });
    const path = Array.from({ length: 101 }, (_, i) => { const p = mapPoint(GrammarKart.distance * i / 100); return `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`; }).join(' ');
    for (const id of ['map-road', 'map-line']) document.getElementById(id).setAttribute('d', path);
    for (const [id, distance] of [['map-start', 0], ['map-finish', GrammarKart.distance]]) { const p = mapPoint(distance), marker = document.getElementById(id); marker.setAttribute('cx', p.x); marker.setAttribute('cy', p.y); }
    const mapPlayer = document.getElementById('map-player');
    const initialPoint = mapPoint(0);
    mapPlayer.setAttribute('cx', initialPoint.x);
    mapPlayer.setAttribute('cy', initialPoint.y);
    let mapDistance = 0;
    const updateMapPlayer = distance => {
      if (minimap.hidden || distance === mapDistance) return;
      mapDistance = distance;
      const point = mapPoint(distance);
      mapPlayer.setAttribute('cx', point.x);
      mapPlayer.setAttribute('cy', point.y);
    };
    mapToggle.addEventListener('click', () => { minimap.hidden = !minimap.hidden; mapToggle.textContent = minimap.hidden ? '미니맵 열기' : '미니맵 닫기'; mapToggle.setAttribute('aria-expanded', String(!minimap.hidden)); });
    bindSound();
    document.getElementById('lesson-label').textContent = lessonLabel(lesson);
    const ui = {
      speed: document.getElementById('speed'), place: document.getElementById('place'), time: document.getElementById('time'), meters: document.getElementById('meters'),
      lap: document.getElementById('lap'), bar: document.getElementById('bar'), question: document.getElementById('question'), item: document.getElementById('item'), weapon: document.getElementById('weapon'), toast: document.getElementById('toast-area')
    };
    root.querySelector('.track-wrap').append(document.getElementById('left'), document.getElementById('right'));
    root.querySelector('main').insertBefore(ui.question, root.querySelector('.track-wrap'));
    ui.question.hidden = true;
    ui.missile = $('button', 'control weapon', '미사일'); ui.missile.id = 'missile'; ui.missile.type = 'button'; ui.missile.disabled = true;
    ui.shield = $('button', 'control weapon', '방어막'); ui.shield.id = 'shield'; ui.shield.type = 'button'; ui.shield.disabled = true;
    ui.ice = $('button', 'control weapon', '빙결 0'); ui.ice.id = 'ice'; ui.ice.type = 'button'; ui.ice.disabled = true;
    ui.cannon = $('button', 'control weapon', '대포 0'); ui.cannon.id = 'cannon'; ui.cannon.type = 'button'; ui.cannon.disabled = true;
    ui.rocket = $('button', 'control weapon', '비행 0'); ui.rocket.id = 'rocket'; ui.rocket.type = 'button'; ui.rocket.disabled = true;
    root.querySelector('.controls').append(ui.missile, ui.shield, ui.ice, ui.cannon, ui.rocket);
    const targetHint = $('div', 'target-hint', '앞차 없음'); root.querySelector('.hint').append(targetHint);
    let pendingAnswer = false, paused = false, started = false;
    const pauseButton = $('button', 'back', '일시정지'); pauseButton.id = 'race-pause-button'; pauseButton.type = 'button';
    if (app.mode === 'solo') root.querySelector('#leave').before(pauseButton);
    const pauseNotice = $('div', 'race-pause'); pauseNotice.hidden = true;
    pauseNotice.setAttribute('role', 'status');
    pauseNotice.innerHTML = '<p>레이스가 일시정지되었습니다.</p><button type="button">계속 달리기</button>';
    root.querySelector('.track-wrap').append(pauseNotice);
    let questionTimer;
    let questionButtons = [];
    let feedbackTimer = 0, feedbackDeadline = 0, feedbackRemaining = 0;
    function hideFeedback() {
      feedbackTimer = 0; feedbackRemaining = 0;
      if (app.race !== race || race.question) return;
      questionTimer = null; questionButtons = [];
      if (answeredThisRace >= questionLimit) {
        ui.question.hidden = false; ui.question.classList.add('waiting');
        ui.question.innerHTML = '<div><h2>이번 판 문제 완료!</h2><p>결승까지 달려요.</p></div>';
      } else {
        ui.question.hidden = true; root.querySelector('.race-shell')?.classList.remove('question-active');
      }
    }
    function scheduleFeedback(ms) {
      clearTimeout(feedbackTimer); feedbackDeadline = performance.now() + ms;
      feedbackTimer = setTimeout(hideFeedback, ms);
    }
    const setText = (node, value) => {
      if (node.textContent !== value) node.textContent = value;
    };
    let lastLap = 0;
    const toast = text => { ui.toast.innerHTML = ''; const t = $('div', 'toast', text); ui.toast.append(t); setTimeout(() => t.remove(), 750); };
    const setDisabled = (node, disabled) => {
      if (node.disabled !== disabled) node.disabled = disabled;
    };
    const race = window.GrammarKart.createRace({
      canvas: document.getElementById('track'), lesson, mode: app.mode, playerId: options.playerId || 'me', playerName: options.playerName || '나',
      kartDesign: options.kartDesign, kartColor: options.kartColor, map: options.map, laps: options.laps || 7, seenQuestionIds: [...progress.seen],
      onProgress: state => {
        window.KartAudio?.setEngineSpeed?.(state.speed, state.boosted);
        updateMapPlayer(state.lapDistance ?? (state.distance % GrammarKart.distance));
        if (!minimap.hidden) {
          const label = `코스 현재 위치 ${state.distance} / ${state.total}미터`;
          if (minimap.getAttribute('aria-label') !== label) minimap.setAttribute('aria-label', label);
        }
        setText(ui.speed, String(state.speed));
        setText(ui.place, `${state.rank} / ${state.standings.length}`);
        setText(ui.lap, `LAP ${state.lap || 1} / ${state.laps || options.laps || 7}`);
        if (state.lap && state.lap !== lastLap) { if (lastLap) toast(state.lap === state.laps ? '마지막 랩!' : `LAP ${state.lap}!`); lastLap = state.lap; }
        setText(ui.time, fmt(state.elapsed));
        setText(ui.meters, `${state.distance} / ${state.total} m`);
        const fill = `scaleX(${state.distance / state.total})`;
        if (ui.bar.style.transform !== fill) ui.bar.style.transform = fill;
        const meter = `${Math.round(state.charge / 3 * 100)}%`;
        setText(ui.item, state.boostStock ? `부스터 ×${state.boostStock}` : state.charge >= 3 ? '부스터 준비' : '부스터 '+meter);
        if (ui.item.style.getPropertyValue('--meter') !== meter) ui.item.style.setProperty('--meter', meter);
        const heldItem = heldItems[state.heldItem];
        setText(ui.weapon, heldItem?.label || '아이템 없음');
        const icon = heldItem?.icon || '';
        if (ui.weapon.dataset.itemIcon !== icon) ui.weapon.dataset.itemIcon = icon;
        setDisabled(ui.weapon, !heldItem);
        const missileCount = (state.missiles || 0) + (state.heldItem === 'missile' ? 1 : 0);
        setText(ui.missile, `미사일 ${missileCount}`); setDisabled(ui.missile, !missileCount);
        const shieldCount = (state.shields || 0) + (state.heldItem === 'shield' ? 1 : 0);
        setText(ui.shield, `방어막 ${shieldCount}`); setDisabled(ui.shield, !shieldCount);
        setText(ui.ice, `❄ 빙결 ${state.iceStocks || 0}`); setDisabled(ui.ice, !state.iceStocks);
        setText(ui.cannon, `💥 대포 ${state.cannonStocks || 0}`); setDisabled(ui.cannon, !state.cannonStocks);
        setText(ui.rocket, state.flying ? `🚀 비행 ${Math.ceil(state.flightRemaining)}초` : `🚀 비행 ${state.rocketStocks || 0}`); setDisabled(ui.rocket, !state.rocketStocks || state.flying);
        let target;
        for (const row of state.standings) {
          if (!row.me && row.distance > state.distance && row.distance - state.distance < 220 && (!target || row.distance < target.distance)) target = row;
        }
        setText(targetHint, target ? `🎯 앞차: ${target.name}` : '🎯 앞차 없음 · 공격 아이템은 소모되지 않아요');
        ui.item.classList.toggle('ready', state.boostStock > 0 || state.charge >= 3);
        if (questionTimer && state.gateRemaining != null) setText(questionTimer, `판정선까지 약 ${state.gateRemaining}초 · 통과 시 판정`);
        questionButtons.forEach((button,index)=>{ const selected = index === state.answerLane; button.classList.toggle('lane-selected', selected); button.setAttribute('aria-pressed', String(selected)); });
        options.onProgress?.(state);
        if (window.parent !== window && app.mode === 'multi') window.parent.postMessage({ type: 'grammar-kart-progress', state }, location.origin);
      },
      onEvent: event => { if (!['banana','missile','shield'].includes(event.kind)) audio(['banana_hit','hit','contact','drift','offroad'].includes(event.kind) ? 'skid' : ['ice','cannon'].includes(event.kind) ? event.kind : event.kind === 'skyrocket' ? 'boost' : event.kind === 'pad' ? 'boost' : 'item'); options.onEvent?.(event); },
      onQuestion: ({ question, number, total }) => {
        pendingAnswer = false; clearTimeout(feedbackTimer); feedbackTimer = 0; feedbackRemaining = 0;
        ui.question.hidden = false; root.querySelector('.race-shell')?.classList.add('question-active');
        ui.question.classList.remove('waiting'); ui.question.innerHTML = '';
        questionTimer = $('span', 'question-timer', '판정선 접근 중');
        const head = $('div', 'question-head'); head.append($('span', '', `Q${number}/${total || questionLimit} · 답안 레인으로 이동`), questionTimer);
        const kor = $('p', '', question.kor || '빈칸에 들어갈 알맞은 답을 고르세요.');
        const eng = $('h2', '', question.eng || question.question || question.prompt || '알맞은 답을 고르세요.');
        const choices = $('div', 'choices');
        if (question.type === 'input') {
          const form = $('form', 'kart-answer-form'); const input = $('input'); input.type = 'text'; input.placeholder = '답을 입력하세요'; input.setAttribute('aria-label', '정답 입력');
          const submit = $('button', '', '제출'); submit.type = 'submit';
          input.addEventListener('focus', () => { keyHolds.left.clear(); keyHolds.right.clear(); updateSteer(); });
          form.addEventListener('submit', e => { e.preventDefault(); if (!paused && input.value.trim() && !pendingAnswer) race.answer(input.value); });
          form.append(input, submit); choices.append(form);
        } else question.opts.forEach((choice, i) => {
          const button = $('button', '', `${'ABCD'[i]}. ${choice}`); button.type = 'button'; button.dataset.answer = choice;
          button.addEventListener('click', () => choose(choice)); choices.append(button);
        });
        ui.question.append(head, kor, eng, choices);
        questionButtons = Array.from(choices.querySelectorAll('button'));
        requestAnimationFrame(() => ui.question.classList.toggle('has-overflow', ui.question.scrollHeight > ui.question.clientHeight + 1));
        options.onQuestion?.(question);
      },
      onAnswer: result => {
        pendingAnswer = true;
        answeredThisRace++;
        if (progress.ids.includes(result.questionId)) progress.seen.add(result.questionId);
        const cycleComplete = progress.ids.length > 0 && progress.seen.size === progress.ids.length;
        if (cycleComplete) { completedCycle = true; progress.seen.clear(); }
        saveLessonProgress(lesson, progress.seen);
        updateQuestionProgress();
        for (const button of questionButtons) {
          button.disabled = true;
          if (button.dataset.answer === result.answer) button.classList.add('correct');
          else if (button.dataset.answer === result.choice) button.classList.add('wrong');
        }
        if (questionTimer) questionTimer.textContent = result.correct ? '정답!' : '오답 · 정답 '+result.answer;
        const questionLabel = ui.question.querySelector('.question-head > span:first-child');
        if (questionLabel) questionLabel.textContent = '판정 완료';
        audio(result.correct ? 'correct' : 'wrong');
        toast(cycleComplete ? '단원 문제 한 바퀴 완료!' : result.correct ? (result.reward ? `정답! ${({ boost: '부스터', missile: '미사일', shield: '방어막', ice: '빙결' })[result.reward]} 획득` : '정답! 아이템이 이미 가득해요') : '오답 · 정답 '+result.answer);
        options.onAnswer?.(result);
        if (window.parent !== window && app.mode === 'multi') window.parent.postMessage({ type: 'grammar-kart-answer', result }, location.origin);
        scheduleFeedback(1800);
      },
      onFinish: state => {
        race.destroy(); app.race = null;
        audio('finish'); window.KartAudio?.stopMusic?.(); options.onFinish?.(state);
        if (window.parent !== window && app.mode === 'multi') window.parent.postMessage({ type: 'grammar-kart-finish', state }, location.origin);
        if (app.mode === 'solo') { const map = options.map || 'coastal', best = bestFor(lesson, map, options.laps || 7); if (!best || state.elapsed < best) saveBest(lesson, map, options.laps || 7, state.elapsed); }
        showResult(state, lesson, completedCycle);
      }
    });
    app.race = race;
    function choose(value) { if (paused || pendingAnswer || !race.question) return; race.selectGateLane(race.question.opts.indexOf(value)); }
    function useItem() { if (!paused && race.useItem()) { audio('boost'); toast('BOOST!'); } }
    function useWeapon(kind) {
      if (paused) return;
      const state = race.getState();
      const item = kind || state.heldItem;
      if (!item) return;
      if (race.useWeapon(item)) {
        if (!['ice','cannon','skyrocket'].includes(item)) audio(item === 'missile' ? 'missile' : 'item');
        toast(heldItems[item].toast);
      } else if (['missile','ice','cannon'].includes(item) && (state.heldItem === item || (item === 'missile' && state.missiles))) {
        toast('앞차가 있을 때 발사!');
      }
    }
    ui.item.addEventListener('click', useItem); ui.weapon.addEventListener('click', () => useWeapon());
    ui.missile.addEventListener('click', () => useWeapon('missile')); ui.shield.addEventListener('click', () => useWeapon('shield')); ui.ice.addEventListener('click', () => useWeapon('ice')); ui.cannon.addEventListener('click', () => useWeapon('cannon')); ui.rocket.addEventListener('click', () => useWeapon('skyrocket'));
    document.getElementById('leave').addEventListener('click', () => { race.stop(); window.KartAudio?.stopMusic?.(); showMenu(); });
    const pointerDirections = new Map();
    const keyHolds = { left: new Set(), right: new Set() };
    const directionForKey = key => ['ArrowLeft', 'a', 'A'].includes(key) ? 'left' : ['ArrowRight', 'd', 'D'].includes(key) ? 'right' : '';
    const isHeld = dir => keyHolds[dir].size > 0 || [...pointerDirections.values()].includes(dir);
    const updateSteer = () => race.setSteer((isHeld('right') ? 1 : 0) - (isHeld('left') ? 1 : 0));
    const clearHeld = () => {
      pointerDirections.clear();
      keyHolds.left.clear(); keyHolds.right.clear();
      updateSteer();
    };
    const onPointerDown = dir => ev => {
      ev.preventDefault();
      if (paused) return;
      pointerDirections.set(ev.pointerId, dir);
      ev.currentTarget.setPointerCapture(ev.pointerId);
      updateSteer();
    };
    const onPointerRelease = ev => {
      if (pointerDirections.delete(ev.pointerId)) updateSteer();
    };
    for (const dir of ['left', 'right']) {
      const button = document.getElementById(dir);
      button.addEventListener('pointerdown', onPointerDown(dir));
      button.addEventListener('lostpointercapture', onPointerRelease);
    }
    const keydown = ev => {
      if (ev.key === 'Escape' && app.race === race && !paused) { ev.preventDefault(); pauseRace(); return; }
      if (paused || app.race !== race || ev.target.closest?.('input, textarea, select, [contenteditable=true]')) return;
      const direction = directionForKey(ev.key);
      if (direction) { ev.preventDefault(); keyHolds[direction].add(ev.key); updateSteer(); }
      if ('1234'.includes(ev.key) && ev.key.length === 1 && race.question) { const choice = race.question.opts[Number(ev.key) - 1]; if (choice) choose(choice); }
      if (ev.code === 'Space' && (!ev.target.closest?.('button, summary, a') || ev.target.closest?.('.choices button'))) { ev.preventDefault(); useItem(); }
      if (ev.key === 'c' || ev.key === 'C') { ev.preventDefault(); useWeapon('ice'); }
      if (ev.key === 'x' || ev.key === 'X') { ev.preventDefault(); useWeapon(); }
    };
    const keyup = ev => {
      const direction = directionForKey(ev.key);
      if (direction && keyHolds[direction].delete(ev.key)) updateSteer();
    };
    const pauseRace = () => { clearHeld(); if (app.mode !== 'solo' || paused || race.getState().finished) return; paused = true; race.pause(); if (feedbackTimer) { feedbackRemaining = Math.max(1, feedbackDeadline-performance.now()); clearTimeout(feedbackTimer); feedbackTimer=0; } pauseNotice.hidden = false; pauseNotice.querySelector('button').focus({preventScroll:true}); };
    pauseButton.addEventListener('click', pauseRace);
    const visibilityChange = () => { if (document.visibilityState === 'hidden') pauseRace(); };
    pauseNotice.querySelector('button').addEventListener('click', () => {
      if (document.hidden || !paused) return;
      paused = false; pauseNotice.hidden = true; pauseButton.blur(); if (feedbackRemaining) scheduleFeedback(feedbackRemaining);
      if (started) race.resume(); else { started = true; race.start(); }
    });
    window.addEventListener('pointerup', onPointerRelease);
    window.addEventListener('pointercancel', onPointerRelease);
    window.addEventListener('keydown', keydown); window.addEventListener('keyup', keyup);
    window.addEventListener('blur', pauseRace);
    document.addEventListener('visibilitychange', visibilityChange);
    const destroy = race.destroy;
    race.destroy = () => {
      clearTimeout(feedbackTimer);
      window.removeEventListener('pointerup', onPointerRelease);
      window.removeEventListener('pointercancel', onPointerRelease);
      window.removeEventListener('keydown', keydown); window.removeEventListener('keyup', keyup);
      window.removeEventListener('blur', pauseRace);
      document.removeEventListener('visibilitychange', visibilityChange);
      clearHeld();
      return destroy();
    };
    if (options.autoStart !== false) {
      [3, 2, 1].forEach((count, index) => setTimeout(() => {
        if (app.race !== race) return;
        toast(String(count)); audio('countdown');
      }, index * 1000));
      setTimeout(() => {
        if (app.race !== race) return;
        if (!paused) { toast('GO!'); audio('go'); started = true; race.start(); }
      }, 3000);
    }
    return race;
  }
  function showResult(state, lesson, completedCycle) {
    const raceOptions = app.options;
    const solo = app.mode === 'solo';
    const mapKeys = Object.keys(maps);
    const nextMap = mapKeys[(mapKeys.indexOf(raceOptions?.map || 'coastal') + 1) % mapKeys.length];
    const page = window.KartFinish.render(root, state, {
      formatTime: fmt, bestTime: bestFor(lesson, raceOptions?.map || 'coastal', raceOptions?.laps || 7) || null, design: raceOptions?.kartDesign || selectedDesign, color: raceOptions?.kartColor || selectedColor,
      onAgain: () => {
        const nextOptions = solo ? { ...raceOptions, map: nextMap } : raceOptions;
        if (solo) { selectedMap = nextMap; try { localStorage.setItem('grammar-kart-map', nextMap); } catch (_) {} }
        tryFullscreen(); window.KartAudio?.unlock?.(); window.KartAudio?.startMusic?.(); startRace(nextOptions);
      },
      onMenu: showMenu
    });
    if (solo && page) {
      page.querySelector('.kf-again').textContent = `${maps[nextMap].name}에서 이어 달리기 →`;
      const progress = lessonProgress(lesson);
      const remaining = progress.ids.length - progress.seen.size;
      const message = completedCycle ? `단원 한 바퀴 완료! 새 순환 ${progress.seen.size}/${progress.ids.length} · ${remaining}문제 남음` : `단원 ${progress.seen.size}/${progress.ids.length} · ${remaining}문제 남음`;
      page.querySelector('.kf-facts')?.append($('span', 'kf-fact kart-finish-progress', message));
    }
  }
  window.GrammarKartApp = { mount: startRace, showMenu, get race() { return app.race; } };
  window.addEventListener('pagehide', () => window.KartAudio?.destroy?.());
  window.addEventListener('message', event => {
    if (event.origin !== location.origin || app.mode !== 'multi' || !app.race) return;
    if (event.data?.type === 'grammar-kart-opponents') app.race.setOpponents(event.data.players || []);
    if (event.data?.type === 'grammar-kart-start') app.race.start();
  });
  showMenu();
})();
