/* Shared race surface for solo and classroom rooms. No network assumptions here. */
(function () {
  'use strict';
  const art = {};
  const raceAtlases = new Map();
  function prepareRaceAtlas(key, image) {
    if (typeof createImageBitmap !== 'function') return;
    const prepare = () => {
      // Keep garage artwork full-size; race sprites are at most 108 logical pixels wide.
      createImageBitmap(image, { resizeWidth: 768, resizeHeight: 256, resizeQuality: 'high' })
        .then(bitmap => raceAtlases.set(key, bitmap)).catch(() => {});
    };
    if (image.complete && image.naturalWidth) prepare();
    else image.addEventListener('load', prepare, { once: true });
  }
  const KART_PAINT = { cyan: '#4b95df', coral: '#f65b65', gold: '#ffd04e', violet: '#a879ed', lime: '#94db64', pink: '#ef8bc0' };
  if (typeof Image !== 'undefined') {
    for (const [key, file] of Object.entries({ backdrop: 'coastal-v3/paddock.webp', hillBackdrop: 'hill-panorama-v1.jpg', roadside: 'coastal-v3/roadside.webp', obstacles: 'race-obstacles-atlas.webp', items: 'race-items-atlas.webp', teal: 'kart-rear-teal.webp', red: 'kart-rear-red.webp', yellow: 'kart-rear-yellow.webp' })) {
      const img = new Image(); img.decoding = 'async'; img.src = `assets/art/${['teal','red','yellow'].includes(key) ? 'coastal-v3/' : ''}${file}`; art[key] = img;
    }
    for (const design of ['teal', 'red', 'yellow']) for (const pose of ['left', 'right']) {
      const img = new Image(); img.decoding = 'async'; img.src = `assets/art/coastal-v3/kart-${pose}-${design}.webp`;
      art[`${design}-${pose}`] = img;
    }
    for (const design of ['teal', 'red', 'yellow']) {
      const img = new Image(); img.decoding = 'async'; img.src = `assets/art/coastal-v3/kart-showcase-${design}.webp`;
      art[`showcase-${design}`] = img;
    }
    const atlas = new Image(); atlas.decoding = 'async'; atlas.src = 'assets/art/kart-blue-atlas-v1.png'; art.blueAtlas = atlas; prepareRaceAtlas('blueAtlas', atlas);
    for (const name of ['fox','robot','owl','raccoon','digger','penguin','frog','rabbit']) { const img = new Image(); img.decoding = 'async'; img.src = `assets/art/kart-${name}-v1.webp`; art[name] = img; prepareRaceAtlas(name, img); }
    art.variants = new Map();
  }
  const TOTAL = 1800;
  const isCity = map => map === 'neon' || map === 'nyc' || map === 'seoul' || map === 'tokyo';
  const courseCenter = (map, at) => {
    const phase = at * 2 * Math.PI / TOTAL;
    if (map === 'nyc') return Math.sin(phase) * 76 + Math.sin(phase * 3 + .55) * 29;
    if (map === 'tokyo') return Math.sin(phase * 2) * 58 + Math.cos(phase * 3) * 37;
    if (map === 'seoul') return Math.sin(phase * 2 + .34) * 76 - Math.sin(phase) * 40;
    return map === 'neon' ? Math.sin(phase * 3) * 95 + Math.sin(phase) * 28 : map === 'snow' ? Math.sin(phase * 2) * 80 + Math.sin(phase) * 32 : map === 'hill' ? Math.sin(phase * 2) * 90 + Math.sin(phase) * 35 : Math.sin(phase * 2) * 65 + Math.sin(phase) * 40;
  };
  const skyColors = {
    neon: ['#1b164e', '#b06bb8'],
    nyc: ['#677caa', '#f4bd9c'],
    seoul: ['#5c92c1', '#e7c9b5'],
    tokyo: ['#303d67', '#e7a0a2'],
    snow: ['#a5d8f2', '#eaf9ff']
  };
  const QUESTION_MARKS = [450, 900, 1350];
  const FRAME_INTERVAL = 1000 / 60;
  const FRAME_TOLERANCE = 2.5;
  const COLORS = ['#ffce51', '#f66a60', '#69def0', '#b79aff', '#8ee47e', '#ff9ccb'];
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const norm = s => String(s).trim().toLowerCase().replace(/[.!?\s]+/g, '');
  function tinted(source, key, color) {
    if (!source?.complete || !source.naturalWidth) return null;
    if (art.variants.has(key)) return art.variants.get(key);
    const canvas = document.createElement('canvas'); canvas.width = Math.min(256, source.naturalWidth); canvas.height = Math.round(source.naturalHeight * canvas.width / source.naturalWidth);
    const context = canvas.getContext('2d', { willReadFrequently: true }); context.drawImage(source, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const hex = KART_PAINT[color] || KART_PAINT.cyan;
    const target = [1,3,5].map(i => parseInt(hex.slice(i,i+2),16));
    for (let i = 0; i < pixels.data.length; i += 4) {
      const r = pixels.data[i], g = pixels.data[i+1], b = pixels.data[i+2];
      const hi = Math.max(r,g,b), lo = Math.min(r,g,b), spread = hi - lo;
      if (pixels.data[i+3] < 10 || hi < 70 || spread < 27) continue;
      const amount = Math.min(.88, (spread / 100) * .65);
      const light = (r + g + b) / 3 / 170;
      for (let channel = 0; channel < 3; channel++) pixels.data[i+channel] = pixels.data[i+channel] * (1-amount) + target[channel] * light * amount;
    }
    context.putImageData(pixels, 0, 0);
    art.variants.set(key, canvas);
    return canvas;
  }
  function spriteFor(design, color, pose = 'rear') {
    const turn = art[`${design}-${pose}`];
    const source = turn?.complete && turn.naturalWidth ? turn : art[design] || art.teal;
    return tinted(source, `${design}:${color}:${source === turn ? pose : 'rear'}`, color);
  }
  function paintPreview(canvas, design = 'teal', color = 'cyan') {
    const image = spriteFor(design, color);
    if (!image) { art[design]?.addEventListener('load', () => paintPreview(canvas, design, color), { once: true }); return; }
    const context = canvas.getContext('2d'); context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
  }
  function paintShowcase(canvas, design = 'teal', color = 'cyan') {
    const atlas = design === 'teal' && color === 'cyan' ? art.blueAtlas : art[design];
    if ((['fox','robot','owl','raccoon','digger','penguin','frog','rabbit'].includes(design) || (design === 'teal' && color === 'cyan')) && atlas) {
      if (!atlas.complete || !atlas.naturalWidth) { atlas.addEventListener('load', () => paintShowcase(canvas, design, color), { once: true }); return; }
      const context = canvas.getContext('2d'); context.clearRect(0, 0, canvas.width, canvas.height); context.drawImage(atlas, design === 'frog' ? atlas.naturalWidth/3 : 0, 0, atlas.naturalWidth/3, atlas.naturalHeight, 0, 0, canvas.width, canvas.height); return;
    }
    const source = art[`showcase-${design}`] || art[design];
    const image = tinted(source, `showcase:${design}:${color}:${source === art[design] ? 'fallback' : 'full'}`, color);
    if (!image) { source?.addEventListener('load', () => paintShowcase(canvas, design, color), { once: true }); return; }
    const context = canvas.getContext('2d'); context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
  }
  const BASE_COURSE = Array.from({ length: 13 }, (_, i) => {
    const base = 115 + i * 125;
    const obstacleLane = [-.55, 0, .55, 0, .55, -.55][i % 6];
    const padLane = obstacleLane === 0 ? (i % 2 ? -.55 : .55) : 0;
    return [
      { at: base, lane: obstacleLane, kind: i % 5 === 3 ? 'oil' : i % 5 === 4 ? 'roadblock' : i === 2 ? 'barrier' : 'cone' },
      { at: base + 20, lane: padLane, kind: 'pad' },
      { at: base + 43, lane: -padLane || -.55, kind: 'star' },
      { at: base + 68, lane: i % 2 ? .55 : -.55, kind: 'box' },
      ...(i % 2 === 0 ? [{ at: base + 96, lane: i % 4 ? -.55 : .55, kind: 'banana' }] : [])
    ];
  }).flat();
  const COURSE = BASE_COURSE.concat(
    [[270,-.55],[810,.55],[1260,0]].flatMap(([at,lane]) =>
      Array.from({length:3},(_,i) => ({at:at+i*12,lane,kind:'coin'}))),
    [[1250,-.55]].flatMap(([at,lane]) => [
      {at,lane,kind:'barrier'}, {at:at+20,lane:-lane,kind:'pad'}
    ])
  ).sort((a,b) => a.at-b.at);

  // Events are sorted by distance. Only inspect the span a kart can see or cross.
  function afterDistance(events, at) {
    let first = 0;
    let last = events.length;
    while (first < last) {
      const middle = (first + last) >>> 1;
      if (events[middle].at <= at) first = middle + 1;
      else last = middle;
    }
    return first;
  }

  function lessonQuestions(lesson) {
    const seen = new Set();
    return ((typeof GAME_QUESTIONS !== 'undefined' && GAME_QUESTIONS[lesson]?.questions) || []).filter(q => {
      if (!q.id || seen.has(q.id) || (q.type === 'input' ? !q.ans : !Array.isArray(q.opts) || q.opts.length !== 4 || !q.opts.some(o => norm(o) === norm(q.ans)))) return false;
      seen.add(q.id); return true;
    });
  }

  function makeRace(options) {
    const { canvas, lesson, mode = 'solo', onProgress = () => {}, onAnswer = () => {}, onFinish = () => {}, onQuestion = () => {} } = options;
    const ctx = canvas.getContext('2d', { alpha: false });
    const map = options.map || 'coastal';
    const city = isCity(map);
    const cityScenery = city ? window.KartCityScenery : null;
    const scenery = cityScenery || window.KartClassicScenery;
    const laps = mode === 'solo' ? clamp(Math.floor(Number(options.laps) || 7), 1, 15) : [1, 3, 5].includes(options.laps) ? options.laps : 1;
    const total = TOTAL * laps;
    const pool = lessonQuestions(lesson);
    const questionLimit = Math.min(pool.length, laps * QUESTION_MARKS.length);
    let answeredCount = 0;
    let deck = [];
    let deckIndex = 0;
    let raf = 0;
    let previous = 0;
    let elapsed = 0;
    let questionIndex = 0;
    let question = null;
    const answerLanes = [-.75,-.25,.25,.75];
    let gate = null;
    const gateZones = [];
    let completedGate = '';
    let laneTarget = null;
    function setGateQuestion(q, occurrence, gateAt) {
      if (!q) { gate = null; return; }
      const key = `${q.id}:${occurrence ?? q.occurrenceIndex ?? 0}`;
      if (gate?.key === key || completedGate === key) return;
      const reading = (q.eng || '').length + (q.opts || []).join(' ').length;
      gate = { key, question: q, at: Number.isFinite(gateAt) ? clamp(gateAt, distance, total) : Math.min(total - 20, distance + (reading > 170 ? 380 : 360)) };
      gateZones.push(gate.at);
    }
    function selectGateLane(index) {
      if (!gate || gate.question.type === 'input' || gate.submitted || index < 0 || index > 3) return;
      steer = 0; laneTarget = answerLanes[index];
    }
    function crossGate() {
      if (!gate || gate.submitted || distance < gate.at - 4) return;
      const index = answerLanes.reduce((best,value,i)=>Math.abs(lane-value)<Math.abs(lane-answerLanes[best])?i:best,0);
      const crossed = gate;
      completedGate = crossed.key;
      if (mode === 'solo') { gate = null; answer(crossed.question.type === 'input' ? '' : crossed.question.opts[index]); }
      else { crossed.submitted = true; crossed.index = index; options.onGateChoice?.(crossed.question.opts[index]); }
    }
    function retryGate() {
      if (!gate?.submitted) return false;
      options.onGateChoice?.(gate.question.opts[gate.index]);
      return true;
    }

    let playing = false;
    let finished = false;
    let steer = 0;
    let lean = 0;
    let driftTime = 0;
    let draftTime = 0;
    let draftUntil = 0;
    let wasOffRoad = false;
    let lane = 0;
    let distance = 0;
    let speed = 0;
    let boostUntil = 0;
    let slowUntil = 0;
    let shieldUntil = 0;
    let slipUntil = 0;
    let flightStart = 0;
    let flightUntil = 0;
    let frozenUntil = 0;
    let recoilUntil = 0;
    let charge = 0;
    let boostStock = 0;
    let missiles = 0;
    let shields = 0;
    let boxCount = 0;
    let rewardsGiven = 0;
    let heldItem = '';
    let bananas = [];
    let missilesInFlight = [];
    let impacts = [];
    let seenCues = new Set();
    let remoteInitialized = false;
    let correct = 0;
    let asked = 0;
    let combos = 0;
    let hitUntil = 0;
    let obstaclesHit = 0;
    let padsTaken = 0;
    let starsTaken = 0;
    let opponents = [];
    let effects = [];
    let progressAt = 0;
    let nextDrawAt = 0;
    let renderScale = 1;
    let slowFrames = 0;
    let boostVisual = 0;
    let size = { w: 0, h: 0, scale: 0 };
    let destroyed = false;
    const playerDesign = options.kartDesign || 'teal', playerColor = options.kartColor || 'cyan';
    const roster = ['teal','fox','robot','owl','raccoon','digger','penguin','frog','rabbit'];
    const names = ['스프린트','폭스','로보','아울','라쿤','디거','펭귄','프로그','래빗'];
    const ai = roster.filter(design => design !== playerDesign).map((design, i) => ({
      id: `rival-${design}`, name: names[roster.indexOf(design)], design, kartColor: 'cyan',
      base: (29.5 + (i % 5) * .75) * 43 / 31, lane: [-.62,.52,.06,-.28,.32,-.48,.68,-.08][i],
      color: COLORS[i % COLORS.length], wobble: .2 + i * .025, distance: i < 4 ? 35 * (i + 1) : -35 * (i - 3), slot: i,
      homeLane: [-.62,.52,.06,-.28,.32,-.48,.68,-.08][i]
    }));
    if (mode === 'solo') opponents = ai;
    // Match the classroom server's collision course; solo has extra coin/obstacle events.
    const classroomCourse = BASE_COURSE.filter(event =>
      !['cone','barrier','oil','roadblock','banana'].includes(event.kind) ||
      !QUESTION_MARKS.some(mark => event.at >= mark - 20 && event.at <= mark + 270));
    const lapCourse = mode === 'multi' ? classroomCourse : COURSE;
    const course = Array.from({ length: laps }, (_, lap) => lapCourse.map(event => ({ ...event, at: event.at + lap * TOTAL, lane: ['hill','snow'].includes(options.map) ? -event.lane : event.lane }))).flat();
    const courseBananas = course.filter(event => event.kind === 'banana');
    const hazard = event => ['cone','banana','barrier','oil','roadblock'].includes(event.kind);
    const gateSafeEvent = event => mode === 'solo' && hazard(event) && gateZones.some(at => Math.abs(event.at - at) <= 55);
    if (!['fox','robot','owl','raccoon','digger','penguin','frog','rabbit'].includes(playerDesign)) for (const pose of ['rear', 'left', 'right']) {
      const source = art[pose === 'rear' ? playerDesign : `${playerDesign}-${pose}`];
      if (source?.complete && source.naturalWidth) spriteFor(playerDesign, playerColor, pose);
      else source?.addEventListener('load', () => spriteFor(playerDesign, playerColor, pose), { once: true });
    }

    function shuffle() {
      const seen = new Set(Array.isArray(options.seenQuestionIds) ? options.seenQuestionIds : []);
      const mix = rows => {
        for (let i = rows.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rows[i], rows[j]] = [rows[j], rows[i]]; }
        return rows;
      };
      deck = [...mix(pool.filter(q => !seen.has(q.id))), ...mix(pool.filter(q => seen.has(q.id)))].slice(0, questionLimit);
    }
    function nextQuestion() {
      if (deckIndex >= deck.length || question || finished) return;
      question = deck[deckIndex++];
      asked++;
      setGateQuestion(question, asked);
      onQuestion({ question, number: asked, total: questionLimit, seconds: 16 });
    }
    function answer(choice) {
      if (!question || finished) return false;
      const q = question;
      const good = norm(choice) === norm(q.ans);
      answeredCount++;
      question = null;
      if (gate) completedGate = gate.key; gate = null; laneTarget = null;
      let reward = '';
      if (good) {
        correct++;
        combos++;
        const kinds = ['boost', 'missile', 'shield'];
        for (let i = 0; i < kinds.length; i++) {
          const kind = kinds[(rewardsGiven + i) % kinds.length];
          if (kind === 'boost' && boostStock < 1) { boostStock++; reward = kind; break; }
          if (kind === 'missile' && missiles < 1) { missiles++; reward = kind; break; }
          if (kind === 'shield' && shields < 1) { shields++; reward = kind; break; }
        }
        rewardsGiven++;
        effects.push({ text: ({ boost: 'BOOST 획득!', missile: 'MISSILE 획득!', shield: 'SHIELD 획득!' })[reward], until: elapsed + 1.1, color: '#ffe36c' });
      } else {
        combos = 0;
        effects.push({ text: '계속 달려!', until: elapsed + .9, color: '#ffafaa' });
      }
      onAnswer({ questionId: q.id, choice, correct: good, answer: q.ans, charge, boostStock, missiles, shields, reward, correctCount: correct, asked, answeredCount, questionLimit, distance: Math.round(distance) });
      return good;
    }
    function useItem() {
      if ((!boostStock && charge < 3) || !playing || finished) return false;
      if (boostStock) boostStock--; else charge = 0;
      boostUntil = elapsed + 6;
      effects = [];
      onProgress(getState());
      return true;
    }
    function useWeapon(requested) {
      if (!playing || finished) return false;
      const item = requested || heldItem || (missiles ? 'missile' : shields ? 'shield' : '');
      if (!item || (item !== heldItem && !(item === 'missile' && missiles) && !(item === 'shield' && shields))) return false;
      if (item === 'missile' || item === 'ice' || item === 'cannon') {
        const target = opponents.filter(o => o.distance > distance && o.distance - distance < 220 && !o.finished)
          .sort((a, b) => a.distance - b.distance)[0];
        if (!target) return false;
        if (item === 'ice') {
          if (elapsed < (target.shieldUntil || 0)) target.shieldUntil = 0;
          else { target.slowUntil = elapsed + 2.3; target.frozenUntil = elapsed + 2.3; }
          effects.push({ text: `${target.name} ICE!`, until: elapsed + .9, color: '#9defff' });
        } else { missilesInFlight.push({ targetId: target.id, start: elapsed, from: distance, to: target.distance, kind: item }); if (item === 'cannon') { recoilUntil = elapsed + .3; effects.push({ text: '💥 FIRE!', until: elapsed + .5, color: '#ffdc79' }); } }
      } else if (item === 'skyrocket') {
        flightStart = elapsed; flightUntil = elapsed + 4; slowUntil = 0; frozenUntil = 0; slipUntil = 0;
        effects.push({ text: '🚀 SKY ROCKET!', until: elapsed + 1, color: '#bcecff' });
      } else if (item === 'banana') {
        bananas.push({ at: distance - 4, lane, owner: 'me', until: elapsed + 14 });
        effects.push({ text: 'BANANA DROP!', until: elapsed + .9, color: '#ffe36c' });
      } else {
        shieldUntil = elapsed + 5;
        effects.push({ text: 'SHIELD!', until: elapsed + .9, color: '#a0f9ff' });
      }
      if (item === heldItem) heldItem = '';
      else if (item === 'missile') missiles--;
      else if (item === 'shield') shields--;
      options.onEvent?.({ kind: item, distance: Math.round(distance) });
      onProgress(getState());
      return true;
    }
    function setOpponents(rows) {
      if (mode !== 'multi') return;
      bananas = rows.filter(row => row.banana).map(row => ({ ...row.banana, owner: row.id, until: elapsed + 1.5 }));
      opponents = rows.filter(row => row.id !== options.playerId).map((row, i) => ({
        id: row.id, name: row.name || `RACER ${i + 1}`, color: row.color || COLORS[(i + 1) % COLORS.length],
        design: row.design || 'teal', kartColor: row.kartColor || 'cyan',
        lane: clamp(Number(row.lane) || 0, -.88, .88), distance: clamp(Number(row.distance) || 0, 0, total),
        finished: !!row.finished, hit: !!row.hit
      }));
      for (const row of rows) if (row.lastCue?.kind === 'missile') playCue(row.lastCue);
    }
    function getState() {
      const standings = [{ id: options.playerId || 'me', name: options.playerName || '나', distance, elapsed, me: true, design: playerDesign },
        ...opponents.map(o => ({ id: o.id, name: o.name, distance: o.distance, elapsed: o.finishedAt || null, me: false, design: o.design, frozen: elapsed < (o.frozenUntil || 0) }))]
        .sort((a, b) => b.distance - a.distance || (a.elapsed ?? Infinity) - (b.elapsed ?? Infinity));
      return { distance: Math.round(distance), total, lap: Math.min(laps, Math.floor(distance / TOTAL) + 1), laps, lapDistance: Math.round(distance >= total ? TOTAL : distance % TOTAL), frozen: elapsed < frozenUntil, speed: Math.round(speed * 3.6), lane: +lane.toFixed(2), obstaclesHit, padsTaken, starsTaken,
        elapsed: +elapsed.toFixed(1), questionRemaining: gate ? Math.max(0, Math.ceil((gate.at-distance)/Math.max(speed,14))) : null,
        charge, boostStock, missiles, shields, iceStocks: heldItem === 'ice' ? 1 : 0, cannonStocks: heldItem === 'cannon' ? 1 : 0, rocketStocks: heldItem === 'skyrocket' ? 1 : 0, flying: elapsed < flightUntil, flightRemaining: Math.max(0, +(flightUntil - elapsed).toFixed(1)), slipping: elapsed < slipUntil, heldItem, gatePending: !!gate?.submitted, answerLane: gate ? gate.submitted ? gate.index : answerLanes.reduce((best,value,i)=>Math.abs(lane-value)<Math.abs(lane-answerLanes[best])?i:best,0) : null, gateRemaining: gate ? Math.max(0,Math.ceil((gate.at-distance)/Math.max(speed,14))) : null, correct, asked, answeredCount, questionLimit, lessonQuestionCount: pool.length, rank: standings.findIndex(s => s.me) + 1,
        standings, boosted: elapsed < boostUntil, shielded: elapsed < shieldUntil, finished };
    }
    function resize() {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const scale = renderScale * Math.min(window.devicePixelRatio || 1, 1.15, Math.sqrt(540000 / Math.max(1, rect.width * rect.height)));
      const w = Math.max(Math.round(300 * renderScale), Math.round(rect.width * scale));
      const h = Math.max(Math.round(230 * renderScale), Math.round(rect.height * scale));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      if (size.scale !== scale || size.w !== rect.width || size.h !== rect.height) ctx.setTransform(scale, 0, 0, scale, 0, 0);
      size = { w: rect.width, h: rect.height, scale };
    }
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { resize(); if (!document.hidden && !destroyed) draw(); }) : null;
    observer?.observe(canvas);
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisibilityChange);
    function onVisibilityChange() { previous = performance.now(); nextDrawAt = 0; slowFrames = 0; if (!document.hidden && !destroyed) { resize(); draw(); } }
    function trackCenter(at) { return courseCenter(options.map, at); }
    function trackSlope(at) { return (trackCenter(at + 1) - trackCenter(at - 1)) / 2; }
    function trackHeight(at) { return Math.sin(at / 105) * 5 + Math.sin(at / 245) * 8; }
    function kart(x, y, size, color, label, player = false, design = 'teal', kartColor = 'cyan', hit = false, frozen = false) {
      const pose = player && lean < -.24 ? 'left' : player && lean > .24 ? 'right' : 'rear';
      const atlasImage = design === 'teal' && kartColor === 'cyan' ? art.blueAtlas : ['fox','robot','owl','raccoon','digger','penguin','frog','rabbit'].includes(design) ? art[design] : null;
      const atlasKey = design === 'teal' && kartColor === 'cyan' ? 'blueAtlas' : design;
      const atlas = typeof createImageBitmap === 'function' ? raceAtlases.get(atlasKey) : (atlasImage?.complete && atlasImage.naturalWidth ? atlasImage : null);
      const sprite = atlasImage ? null : spriteFor(design, kartColor, pose);
      if (sprite || atlas) {
        const width = 108 * size;
        ctx.save(); ctx.translate(x, y); ctx.rotate(player ? -lean * .10 + (elapsed < slipUntil ? Math.sin(elapsed*18)*.18 : 0) : hit ? Math.sin(elapsed * 34) * .12 : 0);
        if (!player || elapsed >= flightUntil) { ctx.fillStyle = '#091b2a88'; ctx.beginPath(); ctx.ellipse(0, 2, width * .39, width * .11, 0, 0, 7); ctx.fill(); }
        if (player && elapsed < boostUntil && elapsed >= flightUntil) {
          for (const side of [-1, 1]) {
            const flame=width*(.55+Math.sin(elapsed*29)*.07);
            const fire=ctx.createLinearGradient(0,-width*.08,0,flame);
            fire.addColorStop(0,'#fff6a0');fire.addColorStop(.35,'#ffb42d');fire.addColorStop(1,'#ff5d1600');
            ctx.fillStyle=fire;ctx.beginPath();ctx.moveTo(side*width*.17-width*.045,-width*.08);ctx.lineTo(side*width*.17,flame);ctx.lineTo(side*width*.17+width*.045,-width*.08);ctx.fill();
          }
        }
        const bob = Math.sin(elapsed * 31) * Math.min(speed / 40, 1);
        if (atlas) { const cell = (atlas.width || atlas.naturalWidth) / 3, frame = design === 'frog' ? (pose === 'rear' ? 1 : 0) : (pose === 'rear' ? 0 : 1); ctx.save(); if (pose === 'right') ctx.scale(-1, 1); ctx.drawImage(atlas, frame * cell, 0, cell, atlas.height || atlas.naturalHeight, -width / 2, -width * .90 + bob, width, width); ctx.restore(); }
        else ctx.drawImage(sprite, -width / 2, -width * .90 + bob, width, width);
        if (player && !atlas && speed > 4) for (const side of [-1, 1]) {
          const wheelX = side * width * .35, wheelY = -width * .13, wheelW = width * .105, wheelH = width * .16;
          ctx.save(); ctx.beginPath(); ctx.roundRect(wheelX - wheelW/2, wheelY - wheelH/2, wheelW, wheelH, wheelW*.4); ctx.clip();
          ctx.strokeStyle = '#45545b88'; ctx.lineWidth = Math.max(1, size * 1.4);
          const offset = distance * .6 % (wheelH / 3);
          for (let n = -1; n < 5; n++) { const yy = wheelY - wheelH/2 + n * wheelH/3 + offset; ctx.beginPath(); ctx.moveTo(wheelX-wheelW*.32, yy); ctx.lineTo(wheelX+wheelW*.32, yy+wheelH*.055); ctx.stroke(); }
          ctx.restore();
        }
        if (!player && frozen) { ctx.fillStyle='#9deaffaa';ctx.strokeStyle='#e7ffff';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(-width*.45,-width*.25);ctx.lineTo(-width*.35,-width*.8);ctx.lineTo(0,-width*.98);ctx.lineTo(width*.4,-width*.78);ctx.lineTo(width*.45,-width*.25);ctx.closePath();ctx.fill();ctx.stroke();for(let i=0;i<4;i++){ctx.fillStyle='#e2ffff';ctx.beginPath();ctx.arc(Math.sin(elapsed*5+i*2)*width*.5,-width*(.4+i*.14),width*.04,0,7);ctx.fill();} }
        if (player && elapsed < shieldUntil) { ctx.strokeStyle = '#a0f9ff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(0, -width * .24, width * .43, width * .32, 0, 0, 7); ctx.stroke(); }
        ctx.restore();
        if (label && !player) { ctx.fillStyle = '#fff'; ctx.font = `900 ${player ? 13 : 11}px Nunito`; ctx.textAlign = 'center'; ctx.fillText(label, x, y - width * .53); }
        return;
      }
      ctx.save(); ctx.translate(x, y); ctx.rotate(player ? -lean * .10 + (elapsed < slipUntil ? Math.sin(elapsed*18)*.18 : 0) : 0); ctx.scale(size, size);
      if (!player || elapsed >= flightUntil) { ctx.fillStyle = '#07122188'; ctx.beginPath(); ctx.ellipse(0, 8, 31, 10, 0, 0, 7); ctx.fill(); }
      ctx.fillStyle = '#162338'; ctx.fillRect(-30, -7, 9, 24); ctx.fillRect(21, -7, 9, 24);
      ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(-24, -29, 48, 42, 13); ctx.fill();
      ctx.fillStyle = '#ffffff83'; ctx.beginPath(); ctx.roundRect(-18, -22, 36, 12, 6); ctx.fill();
      ctx.fillStyle = '#17374e'; ctx.beginPath(); ctx.roundRect(-12, -18, 24, 14, 5); ctx.fill();
      ctx.fillStyle = '#fa6569'; ctx.fillRect(-22, 7, 10, 5); ctx.fillRect(12, 7, 10, 5);
      if (player && elapsed < boostUntil) {
        ctx.fillStyle = '#ffe55b';
        for (const dx of [-11, 11]) { ctx.beginPath(); ctx.moveTo(dx - 5, 14); ctx.lineTo(dx, 34 + Math.random() * 14); ctx.lineTo(dx + 5, 14); ctx.fill(); }
      }
      if (!player && frozen) { ctx.fillStyle = '#8edfff88'; ctx.fillRect(-25,-30,50,40); }
      if (player && elapsed < shieldUntil) { ctx.strokeStyle = '#8df6ff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, -6, 37, 0, 7); ctx.stroke(); }
      ctx.restore();
      if (label && !player) { ctx.fillStyle = '#ffffff'; ctx.font = `900 ${player ? 13 : 11}px Nunito`; ctx.textAlign = 'center'; ctx.fillText(label, x, y - 43 * size); }
    }
    function draw() {
      if (document.hidden || destroyed) return;
      if (!size.w || !size.h) resize();
      const { w, h } = size;
      if (!w || !h) return;
      const boosted = elapsed < boostUntil;
      // Small, speed-scaled camera movement keeps the horizon readable while
      // making steering and road motion visible without changing collision math.
      const motion = clamp(speed / 40, 0, 1);
      const cameraBob = Math.sin(distance * .16) * h * .0025 * motion;
      const horizon = h * .34 + cameraBob;
      const viewDepth = 340;
      const speedView = clamp((speed - 12) / 35, 0, 1);
      const lens = 48 - speedView * 4 - boostVisual * 10;
      const farScale = lens / (lens + viewDepth);
      const cameraCenter = trackCenter(distance);
      const cameraSlope = trackSlope(distance);
      const cameraHeight = trackHeight(distance);
      const roadWidth = w * (.68 + boostVisual * .025);
      const slices = new Map();
      const roadPoint = (t, offset = 0) => {
        let slice = slices.get(t);
        if (!slice) {
          const ahead = clamp((1 - t) * viewDepth, -12, viewDepth);
          const at = distance + ahead;
          const scale = lens / (lens + ahead);
          const bend = clamp(trackCenter(at) - cameraCenter - cameraSlope * ahead * .6, -90, 90);
          const rise = trackHeight(at) - cameraHeight;
          slice = {
            x: w * (.5 - lane * .42 * scale + bend * .022 * scale - lean * .022 * (1 - scale)),
            y: horizon + (h * .94 - horizon) * (scale - farScale) / (1 - farScale) - rise * h * .003 * (.25 + scale),
            bank: trackSlope(at) * h * .05 * scale,
            scale
          };
          slices.set(t, slice);
        }
        return { x: slice.x + offset * roadWidth * slice.scale, y: slice.y + offset * slice.bank, scale: slice.scale };
      };
      const scene = {
        map, width: w, height: h, horizon, distance, lane, viewDepth,
        point: (at, offset) => roadPoint(1 - (at - distance) / viewDepth, offset)
      };
      const onBridge = cityScenery?.isBridge(map, distance);
      const sky = ctx.createLinearGradient(0, 0, 0, horizon);
      const [zenith, horizonColor] = skyColors[map] || ['#77b8e3', '#f9e6c2'];
      sky.addColorStop(0, zenith);
      sky.addColorStop(1, horizonColor);
      ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
      const panorama = options.map === 'hill' ? art.hillBackdrop : art.backdrop;
      if (!city && map !== 'snow' && panorama?.complete && panorama.naturalWidth) {
        const drift = -trackSlope(distance) * w * .22 - lane * w * .025;
        ctx.drawImage(panorama, 0, panorama.naturalHeight * .04, panorama.naturalWidth, panorama.naturalHeight * .65,
          -w * .15 + drift, 0, w * 1.3, horizon + 8);
      }
      scenery?.drawBackdrop(ctx, scene);
      const turf = ctx.createLinearGradient(0,horizon,0,h);
      if (onBridge) {
        turf.addColorStop(0, '#476f91');
        turf.addColorStop(.55, '#315e7d');
        turf.addColorStop(1, '#1d4764');
      } else if (city) { turf.addColorStop(0,'#303466'); turf.addColorStop(.55,'#252450'); turf.addColorStop(1,'#191c3b'); } else if (options.map === 'snow') { turf.addColorStop(0,'#e6f8ff'); turf.addColorStop(.55,'#cce8f3'); turf.addColorStop(1,'#a4cedf'); } else if (options.map === 'hill') { turf.addColorStop(0,'#a9c598'); turf.addColorStop(.55,'#7ca278'); turf.addColorStop(1,'#547a59'); } else { turf.addColorStop(0,'#dfd3b7'); turf.addColorStop(.55,'#c6b99a'); turf.addColorStop(1,'#ac9c83'); }
      ctx.fillStyle = turf; ctx.fillRect(0, horizon, w, h - horizon);
      if (onBridge) {
        ctx.fillStyle = '#94c8d829';
        for (let i = 0; i < 12; i++) {
          const y = horizon + (h - horizon) * ((i / 12 + distance / 240) % 1);
          ctx.fillRect((i * .381 % 1) * w, y, w * (.12 + i % 3 * .05), 1 + (y - horizon) / h * 3);
        }
      }
      function strip(a, b, left, right, color) {
        const p1 = roadPoint(a, left), p2 = roadPoint(b, left), p3 = roadPoint(b, right), p4 = roadPoint(a, right);
        ctx.beginPath(); ctx.moveTo(p1.x,p1.y);ctx.lineTo(p2.x,p2.y);ctx.lineTo(p3.x,p3.y);ctx.lineTo(p4.x,p4.y);ctx.closePath();
        ctx.fillStyle = color;ctx.fill();
      }
      // Draw world-space strips far-to-near. The near camera makes road markings
      // and kerbs expand quickly instead of sliding a flat texture underneath.
      const reducedDetail = renderScale < 1;
      const first = Math.ceil((distance + viewDepth) / 8) * 8;
      for (let far = first; far > distance - 16;) {
        // Distant 8 m marks are only a few pixels high. Group them before they enter the near field.
        const distant = far - distance > (reducedDetail ? 96 : 144);
        const near = far - (distant ? (reducedDetail ? 24 : 16) : 8);
        const a = clamp(1 - (near - distance) / viewDepth, 0, 1.04);
        const b = clamp(1 - (far - distance) / viewDepth, 0, 1.04);
        const even = Math.floor(near / (far - near)) % 2 === 0;
        const bridge = cityScenery?.isBridge(map, near);
        far = near;
        strip(a,b,-1.3,1.3, bridge ? (even ? '#746e66' : '#625f5d') : city ? (even ? '#4c356d' : '#372c5d') : options.map === 'snow' ? (even ? '#e8f8ff' : '#cae7f5') : options.map === 'hill' ? (even ? '#88ad7e' : '#7ba173') : (even ? '#d3c6a7' : '#ccbe9f'));
        strip(a,b,-1.09,1.09,even ? '#fff0d4' : '#f36f54');
        strip(a,b,-1,1,even ? '#394451' : '#3c4754');
        strip(a,b,-1.005,-.98,'#f3dec2'); strip(a,b,.98,1.005,'#f3dec2');
        if (even) for (const line of [-.5,0,.5]) strip(a,b,line-.006,line+.006,'#8c9ba0');
        for (const side of [-1,1]) {
          const n=roadPoint(a,side*1.3),f=roadPoint(b,side*1.3);
          const nh=58*n.scale,fh=58*f.scale;
          ctx.beginPath();ctx.moveTo(n.x,n.y);ctx.lineTo(f.x,f.y);ctx.lineTo(f.x,f.y-fh);ctx.lineTo(n.x,n.y-nh);ctx.closePath();
          ctx.fillStyle=bridge ? (map === 'seoul' ? '#6a9b9a' : '#9b8580') : side<0?'#d7c9ac':'#c4b696';ctx.fill();
          ctx.beginPath();ctx.moveTo(n.x,n.y-nh);ctx.lineTo(f.x,f.y-fh);
          ctx.strokeStyle=even?'#fff3d9':'#3675a1';ctx.lineWidth=Math.max(1,6*n.scale);ctx.stroke();
          if (even && (!reducedDetail || !distant)) { ctx.beginPath(); ctx.moveTo(n.x,n.y); ctx.lineTo(n.x,n.y-nh); ctx.strokeStyle='#f8f3dc'; ctx.lineWidth=Math.max(1,5*n.scale); ctx.stroke(); }
        }
      }
      // Keep answer positions visible before a question, underneath every object.
      const selectedLane = gate ? (gate.submitted ? gate.index : answerLanes.reduce((best,value,i)=>Math.abs(lane-value)<Math.abs(lane-answerLanes[best])?i:best,0)) : -1;
      ctx.save(); ctx.textAlign='center'; ctx.textBaseline='middle';
      for(let i=0;i<answerLanes.length;i++){
        const p=roadPoint(1-36/viewDepth,answerLanes[i]),font=Math.max(23,42*p.scale);
        ctx.fillStyle=gate && selectedLane===i ? '#142c4766' : '#172a442b';
        ctx.beginPath();ctx.ellipse(p.x,p.y,font*.8,font*.6,0,0,7);ctx.fill();
        ctx.fillStyle=gate && selectedLane===i ? '#fff5cde0' : gate ? '#ffffffb8' : '#ffffff80';
        ctx.font=`900 ${font}px system-ui`;ctx.strokeStyle='#14283f99';ctx.lineWidth=1.5;ctx.strokeText('ABCD'[i],p.x,p.y);ctx.fillText('ABCD'[i],p.x,p.y);
      }
      ctx.restore();
      // Short world-space edge marks rush past without covering the answer lanes.
      if(speed>12){
        const flow=clamp((speed-12)/23,0,1)*(gate ? .55 : 1);
        for(let n=0;n<8;n+=reducedDetail ? 2 : 1){
          const ahead=((n*11-distance)%88+88)%88+3;
          for(const side of [-1,1]){
            const front=roadPoint(1-ahead/viewDepth,side*.94),back=roadPoint(1-(ahead+5+flow*5)/viewDepth,side*.94);
            ctx.strokeStyle=`rgba(216,242,245,${flow*(.16+front.scale*.32)})`;ctx.lineWidth=Math.max(1,3*front.scale);
            ctx.beginPath();ctx.moveTo(back.x,back.y);ctx.lineTo(front.x,front.y);ctx.stroke();
          }
        }
      }
      if (!city) {
        for (let at = Math.floor((distance + viewDepth) / 64) * 64; at >= distance - 5; at -= 64) {
          for (const side of [-1, 1]) {
            const index = Math.floor(at / 64) + (side > 0 ? 2 : 0);
            const prop = scene.point(at, side * 1.64);
            if (prop.x < -90 || prop.x > w + 90) continue;
            if (map === 'snow') {
              const scale = prop.scale;
              ctx.fillStyle = '#3e6f6d';
              ctx.beginPath();
              ctx.moveTo(prop.x, prop.y - 130 * scale);
              ctx.lineTo(prop.x - 45 * scale, prop.y);
              ctx.lineTo(prop.x + 45 * scale, prop.y);
              ctx.closePath(); ctx.fill();
              ctx.fillStyle = '#e9f9ff';
              ctx.beginPath(); ctx.moveTo(prop.x, prop.y - 130 * scale);
              ctx.lineTo(prop.x - 23 * scale, prop.y - 64 * scale);
              ctx.lineTo(prop.x, prop.y - 74 * scale);
              ctx.lineTo(prop.x + 23 * scale, prop.y - 64 * scale);
              ctx.closePath(); ctx.fill();
            } else if (art.roadside?.naturalWidth) {
              const cell = map === 'hill' ? 1 + index % 3 : index % 4;
              const width = (cell === 3 ? 140 : 205) * prop.scale;
              ctx.drawImage(art.roadside, (cell % 2) * 512, Math.floor(cell / 2) * 512, 512, 512,
                prop.x - width / 2, prop.y - width * .92, width, width);
            }
          }
        }
      }
      scenery?.drawRoadside(ctx, scene);
      const lastVisibleEvent = afterDistance(course, distance + viewDepth) - 1;
      for (let eventIndex = lastVisibleEvent; eventIndex >= 0; eventIndex--) {
        const event = course[eventIndex];
        const delta = event.at - distance;
        if (delta < -18) break;
        if (gateSafeEvent(event)) continue;
        const t = clamp(1 - delta / viewDepth, 0, 1.04), p = roadPoint(t, event.lane), y = p.y;
        if (y < horizon || y > h) continue;
        const x = p.x;
        const sc=Math.max(.34,p.scale*1.4);
        if(event.kind!=='pad'){
          const isHazard=hazard(event),radius=(event.kind==='barrier'?48:30)*sc;
          ctx.fillStyle='#071b2a88';ctx.beginPath();ctx.ellipse(x,y+2,radius*1.15,radius*.35,0,0,7);ctx.fill(); ctx.fillStyle=isHazard?'#ff583b77':'#ffdf6455';ctx.beginPath();ctx.ellipse(x,y,radius,radius*.32,0,0,7);ctx.fill(); if(isHazard){ctx.strokeStyle='#fff3cc';ctx.lineWidth=Math.max(1.5,3*sc);ctx.stroke();}
        }
        if(event.kind==='cone'){
          const r=25*sc, tall=48*sc;
          ctx.fillStyle='#192d4666';ctx.beginPath();ctx.ellipse(x,y,r*1.12,r*.3,0,0,7);ctx.fill();
          ctx.fillStyle='#25354a';ctx.beginPath();ctx.roundRect(x-r,y-r*.25,r*2,r*.55,3*sc);ctx.fill();
          ctx.fillStyle='#ff8753';ctx.beginPath();ctx.moveTo(x,y-tall);ctx.lineTo(x-r*.68,y);ctx.lineTo(x+r*.68,y);ctx.closePath();ctx.fill();
          ctx.fillStyle='#d8583a';ctx.beginPath();ctx.moveTo(x,y-tall);ctx.lineTo(x+r*.68,y);ctx.lineTo(x,y);ctx.closePath();ctx.fill();
          ctx.fillStyle='#fff6db';ctx.beginPath();ctx.moveTo(x-r*.25,y-tall*.64);ctx.lineTo(x+r*.25,y-tall*.64);ctx.lineTo(x+r*.4,y-tall*.42);ctx.lineTo(x-r*.4,y-tall*.42);ctx.closePath();ctx.fill();
        }else if(event.kind==='barrier'){
          const width=92*sc;
          ctx.fillStyle='#172a4555';ctx.beginPath();ctx.ellipse(x,y,width*.46,width*.1,0,0,7);ctx.fill();
          if(art.roadside?.naturalWidth) ctx.drawImage(art.roadside,512,512,512,512,x-width/2,y-width*.92,width,width);
        }else if(event.kind==='oil'){
          ctx.fillStyle='#182032';ctx.beginPath();ctx.ellipse(x,y,36*sc,13*sc,0,0,7);ctx.fill();ctx.strokeStyle='#a67cf3';ctx.lineWidth=3*sc;ctx.stroke();
        }else if(event.kind==='roadblock'){
          ctx.fillStyle='#ffca4a';ctx.fillRect(x-40*sc,y-36*sc,80*sc,29*sc);ctx.strokeStyle='#272d3d';ctx.lineWidth=6*sc;for(let n=-2;n<3;n++){ctx.beginPath();ctx.moveTo(x+n*18*sc,y-36*sc);ctx.lineTo(x+(n+1)*18*sc,y-7*sc);ctx.stroke();}
        }else if(event.kind==='coin'){
          const r=23*sc,cy=y-r*1.5+Math.sin(elapsed*4+event.at)*3*sc;
          const turn=.45+Math.abs(Math.cos(elapsed*3+event.at))*.55;
          ctx.fillStyle='#172a4544';ctx.beginPath();ctx.ellipse(x,y,r*.75,r*.22,0,0,7);ctx.fill();
          ctx.save();ctx.translate(x,cy);ctx.scale(turn,1);
          const gold=ctx.createLinearGradient(-r,-r,r,r);
          gold.addColorStop(0,'#fff7c1');gold.addColorStop(.45,'#ffd568');gold.addColorStop(1,'#df8a23');
          ctx.fillStyle=gold;ctx.strokeStyle='#e29a31';ctx.lineWidth=3*sc;ctx.beginPath();ctx.arc(0,0,r,0,7);ctx.fill();ctx.stroke();
          ctx.strokeStyle='#fff1a5';ctx.lineWidth=2*sc;ctx.beginPath();ctx.arc(0,0,r*.7,0,7);ctx.stroke();
          ctx.fillStyle='#b26d1c';ctx.beginPath();ctx.moveTo(r*.08,-r*.55);ctx.lineTo(-r*.3,r*.06);ctx.lineTo(0,r*.06);ctx.lineTo(-r*.08,r*.55);ctx.lineTo(r*.32,-r*.1);ctx.lineTo(r*.04,-r*.1);ctx.closePath();ctx.fill();ctx.restore();
        }else if(event.kind==='box'){
          const r=25*sc;
          ctx.fillStyle='#172a4566';ctx.beginPath();ctx.ellipse(x,y,r*1.15,r*.3,0,0,7);ctx.fill();
          ctx.fillStyle=options.map === 'hill' ? '#ad83ec' : '#49cddb';ctx.fillRect(x-r,y-r*1.8,r*1.6,r*1.6);
          ctx.fillStyle=options.map === 'hill' ? '#754db4' : '#278eae';ctx.beginPath();ctx.moveTo(x+r*.6,y-r*1.8);ctx.lineTo(x+r,y-r*2);ctx.lineTo(x+r,y-r*.4);ctx.lineTo(x+r*.6,y-r*.2);ctx.closePath();ctx.fill();
          ctx.fillStyle=options.map === 'hill' ? '#e6d4ff' : '#aaf8ed';ctx.beginPath();ctx.moveTo(x-r,y-r*1.8);ctx.lineTo(x-r*.6,y-r*2);ctx.lineTo(x+r,y-r*2);ctx.lineTo(x+r*.6,y-r*1.8);ctx.closePath();ctx.fill();
          ctx.fillStyle='#f5f7dc';ctx.font=`900 ${Math.max(5,30*sc)}px system-ui`;ctx.textAlign='center';ctx.fillText('?',x-r*.15,y-r*.65);
        }else if(event.kind==='banana'&&art.obstacles?.naturalWidth){
          const width=64*sc;
          ctx.fillStyle='#172a4566';ctx.beginPath();ctx.ellipse(x,y,width*.4,width*.1,0,0,7);ctx.fill();
          ctx.drawImage(art.obstacles,384,0,192,192,x-width/2,y-width*164/192,width,width);
        }else if(event.kind==='pad'){
          const r=34*sc;ctx.fillStyle='#238d9e';ctx.fillRect(x-r,y-12*sc,r*2,18*sc);
          for(let n=0;n<3;n++){const yy=y-(n*6-3)*sc;ctx.strokeStyle='#8affed';ctx.lineWidth=3*sc;ctx.beginPath();ctx.moveTo(x-r*.6,yy);ctx.lineTo(x,yy-5*sc);ctx.lineTo(x+r*.6,yy);ctx.stroke();}
        }else{
          const r=23*sc,cy=y-r*1.6+Math.sin(elapsed*4+event.at)*3*sc;
          ctx.fillStyle='#172a4555';ctx.beginPath();ctx.ellipse(x,y,r*.85,r*.22,0,0,7);ctx.fill();
          ctx.fillStyle='#ffe98925';ctx.beginPath();ctx.arc(x,cy,r*1.35,0,7);ctx.fill();
          ctx.fillStyle='#ffdc5c';ctx.beginPath();
          for(let n=0;n<10;n++){const angle=-Math.PI/2+n*Math.PI/5,rr=n%2?r*.48:r;const xx=x+Math.cos(angle)*rr,yy=cy+Math.sin(angle)*rr;n?ctx.lineTo(xx,yy):ctx.moveTo(xx,yy);}ctx.closePath();ctx.fill();
          ctx.strokeStyle='#fff2b0';ctx.lineWidth=Math.max(1,sc*2);ctx.stroke();
        }
      }
      if(gate && gate.question.type !== 'input'){
        const delta=gate.at-distance,t=1-delta/viewDepth;
        if(delta<viewDepth&&delta>=-8){
          const colors=['#71b1ff','#ff8b79','#f4ca67','#dce8f7'];
          const selected=gate.submitted ? gate.index : answerLanes.reduce((best,value,i)=>Math.abs(lane-value)<Math.abs(lane-answerLanes[best])?i:best,0);
          strip(clamp(t,0,1.04),1.035,answerLanes[selected]-.22,answerLanes[selected]+.22,colors[selected]+'24');
          const marker=roadPoint(1-28/viewDepth,answerLanes[selected]);
          const badge=Math.max(24,42*marker.scale);
          ctx.fillStyle=colors[selected];ctx.beginPath();ctx.roundRect(marker.x-badge/2,marker.y-badge*.85,badge,badge,6);ctx.fill();
          ctx.fillStyle='#142c47';ctx.font=`900 ${badge*.65}px system-ui`;ctx.textAlign='center';ctx.fillText('ABCD'[selected],marker.x,marker.y-badge*.1);
          for(let i=0;i<4;i++){
            const p=roadPoint(t,answerLanes[i]),width=w*.27*p.scale,tall=120*p.scale;
            ctx.fillStyle='#12284266';ctx.beginPath();ctx.ellipse(p.x,p.y,width*.55,9*p.scale,0,0,7);ctx.fill();
            ctx.fillStyle=colors[i];ctx.fillRect(p.x-width/2,p.y-8*p.scale,width,8*p.scale);
            ctx.fillStyle=selected===i?colors[i]:'#20364cdc';
            ctx.beginPath();ctx.roundRect(p.x-width/2,p.y-tall,width,tall*.72,8*p.scale);ctx.fill();
            ctx.strokeStyle=colors[i];ctx.lineWidth=(selected===i?4:2)*p.scale;ctx.stroke();
            ctx.fillStyle=selected===i?'#152b42':'#fff';ctx.font=`900 ${Math.max(9,44*p.scale)}px system-ui`;
            ctx.textAlign='center';ctx.fillText('ABCD'[i],p.x,p.y-tall*.48);
            ctx.fillStyle=colors[i];ctx.fillRect(p.x-width*.45,p.y-tall*.27,3*p.scale,tall*.27);ctx.fillRect(p.x+width*.4,p.y-tall*.27,3*p.scale,tall*.27);
          }
          const p=roadPoint(t);ctx.strokeStyle='#ecffefcc';ctx.lineWidth=3*p.scale;
          ctx.beginPath();const l=roadPoint(t,-1),r=roadPoint(t,1);ctx.moveTo(l.x,l.y);ctx.lineTo(r.x,r.y);ctx.stroke();
        }
      }
      for (const banana of bananas) {
        const delta = banana.at - distance, t = clamp(1 - delta / viewDepth, 0, 1.04);
        if (delta < -20 || delta > viewDepth) continue;
        const p = roadPoint(t, banana.lane);
        if (art.obstacles?.complete && art.obstacles.naturalWidth) {
          const width = 68*Math.max(.25,p.scale*1.24);
          ctx.fillStyle = '#081d2880'; ctx.beginPath(); ctx.ellipse(p.x,p.y,width*.4,width*.1,0,0,7); ctx.fill();
          ctx.drawImage(art.obstacles, 384, 0, 192, 192, p.x-width/2,p.y-width*164/192,width,width);
        } else { ctx.textAlign = 'center'; ctx.font = `${Math.max(11, 38*p.scale)}px sans-serif`; ctx.fillText('🍌', p.x, p.y); }
      }
      for (const shot of missilesInFlight) {
        const target = opponents.find(o => o.id === shot.targetId);
        if (!target) continue;
        const flight = clamp((elapsed-shot.start)/.72,0,1);
        const ahead = 12 + (Math.max(12, target.distance-distance) - 12) * flight;
        const p = roadPoint(1-ahead/viewDepth, target.lane*flight), width = (65+flight*20)*p.scale;
        ctx.save();
        // A bright launch flash and a tapered trail make the projectile readable at speed.
        const trail = ctx.createLinearGradient(p.x, p.y, p.x, p.y + width * 2.2);
        trail.addColorStop(0, '#fff9ca'); trail.addColorStop(.3, '#ff8b32bb'); trail.addColorStop(1, '#ff522000');
        ctx.fillStyle = trail; ctx.beginPath(); ctx.moveTo(p.x-width*.17,p.y); ctx.lineTo(p.x+width*.17,p.y); ctx.lineTo(p.x,p.y+width*2.2); ctx.closePath(); ctx.fill();
        if (flight < .2) { ctx.globalAlpha = 1-flight/.2; ctx.fillStyle='#fff4b5'; ctx.beginPath(); ctx.arc(p.x,p.y,width*.55,0,7); ctx.fill(); ctx.globalAlpha=1; }
        ctx.translate(p.x,p.y-width*.3); ctx.rotate(-Math.PI/2);
        if (shot.kind === 'cannon') { ctx.fillStyle='#313844';ctx.beginPath();ctx.arc(0,0,width*.27,0,7);ctx.fill();ctx.fillStyle='#ffad4d';ctx.beginPath();ctx.arc(-width*.26,0,width*.12,0,7);ctx.fill(); } else if (art.items?.complete && art.items.naturalWidth) ctx.drawImage(art.items, 256,0,128,128,-width/2,-width/2,width,width);
        else { ctx.fillStyle='#ffcf63'; ctx.fillRect(-width/2,-width/4,width,width/2); }
        ctx.restore();
        ctx.strokeStyle = '#ffda89aa'; ctx.lineWidth = Math.max(1,width*.13); ctx.beginPath(); ctx.moveTo(p.x,p.y+width*.1); ctx.lineTo(p.x,p.y+width*.9); ctx.stroke();
      }
      for (const impact of impacts) {
        const delta = impact.targetId ? Math.max(12, impact.at-distance) : impact.at-distance;
        const p=roadPoint(1-delta/viewDepth, impact.lane), life=clamp((impact.until-elapsed)/.55,0,1), width=170*p.scale*(1.3-life*.3);
        if (delta < -10 || delta > viewDepth) continue;
        ctx.save(); ctx.globalAlpha=life;
        if (art.items?.complete && art.items.naturalWidth) ctx.drawImage(art.items,512,0,128,128,p.x-width/2,p.y-width*.85,width,width);
        else { ctx.fillStyle='#ffb863';ctx.beginPath();ctx.arc(p.x,p.y-width*.3,width*.4,0,7);ctx.fill(); }
        ctx.strokeStyle='#fff5c9'; ctx.lineWidth=Math.max(2,3*p.scale);
        for (let i=0;i<8;i++) { const angle=i*Math.PI/4, radius=width*(.22+(1-life)*.38); ctx.beginPath(); ctx.moveTo(p.x+Math.cos(angle)*radius*.65,p.y-width*.33+Math.sin(angle)*radius*.65); ctx.lineTo(p.x+Math.cos(angle)*radius,p.y-width*.33+Math.sin(angle)*radius); ctx.stroke(); }
        ctx.beginPath();
        ctx.ellipse(p.x,p.y-width*.33,width*(.22+(1-life)*.13),width*(.16+(1-life)*.08),0,0,7);ctx.stroke();
        ctx.restore();
      }
      if (distance > total - 100) {
        const p = roadPoint(1 - (total - distance) / viewDepth), y = p.y, width = w * p.scale * 1.3;
        if (y < h) { ctx.fillStyle = '#fff'; ctx.fillRect(p.x - width / 2, y, width, Math.max(5,p.scale*12)); ctx.fillStyle = '#17263a'; for(let x=0;x<12;x+=2)ctx.fillRect(p.x-width/2+x*width/12,y,width/12,Math.max(5,p.scale*12)/2); }
      }
      const targetIds = new Set([...missilesInFlight.map(shot => shot.targetId), ...impacts.map(impact => impact.targetId)]);
      const visible = opponents.filter(o => (o.distance - distance > -8 || targetIds.has(o.id)) && o.distance - distance < viewDepth)
        .sort((a,b) => Math.abs(a.distance-distance) - Math.abs(b.distance-distance)).slice(0, 8)
        .sort((a,b) => b.distance - a.distance);
      for (const o of visible) {
        const delta = Math.max(targetIds.has(o.id) ? 12 : 4, o.distance-distance);
        const p = roadPoint(1 - delta / viewDepth, o.lane);
        if (p.y > horizon + 10 && p.y < h * .95) kart(p.x, p.y, .12 + p.scale * .98, o.color, delta > 10 ? o.name : '',
          false, o.design, o.kartColor, o.hit || elapsed < (o.hitUntil || 0), elapsed < (o.frozenUntil || 0));
      }
      const playerPoint = roadPoint(1-4/viewDepth, lane);
      const flightLift = elapsed < flightUntil ? Math.min(1, (elapsed-flightStart)/.55, (flightUntil-elapsed)/.65) : 0;
      const py = playerPoint.y - h * .20 * flightLift + (elapsed < recoilUntil ? 8 * (recoilUntil - elapsed) / .3 : 0);
      const px = playerPoint.x + lean * w * .012 + (elapsed < slipUntil ? Math.sin(elapsed * 22) * w * .016 : 0);
      if ((Math.abs(lean) > .3 || elapsed < slipUntil) && speed > 14) {
        ctx.strokeStyle = driftTime >= .45 ? '#322d25cc' : '#172b3199'; ctx.lineWidth = Math.max(2, w / 450);
        for (const side of [-1, 1]) {
          ctx.beginPath(); ctx.moveTo(px + side * w * .024, py + h * .012);
          ctx.lineTo(px + side * w * .03 - lean * w * .014, py + h * .085); ctx.stroke();
        }
        ctx.fillStyle = driftTime >= .45 ? '#ffd788bb' : '#d9a89a88';
        for (const side of [-1, 1]) { ctx.beginPath(); ctx.arc(px + side * w * .04 - lean * w * .02, py + h * .08, 3 + (Math.sin(elapsed * 18 + side) + 1) * 2, 0, 7); ctx.fill(); }
      }
      if (flightLift > 0) {
        ctx.save();ctx.fillStyle='#091b2a66';ctx.beginPath();ctx.ellipse(px,playerPoint.y,22,7,0,0,7);ctx.fill();ctx.globalAlpha=flightLift*.24;ctx.fillStyle='#bdeeff';ctx.fillRect(0,horizon,w,h-horizon);
        for(let i=0;i<5;i++){const phase=((distance*.015+i*.22)%1), x=w*((i*0.37)%1), y=horizon+phase*(h-horizon), r=6+phase*13;ctx.fillStyle='#e7fbff';ctx.beginPath();ctx.arc(x-r,y,r,0,7);ctx.arc(x,y-r*.35,r*1.25,0,7);ctx.arc(x+r,y,r,0,7);ctx.fill();}
        ctx.globalAlpha=flightLift;ctx.strokeStyle='#d9f9ff';ctx.lineWidth=2;for(let i=0;i<10;i++){const x=w*((i*.173+distance*.001)%1), y=horizon+((i*.319+distance*.006)%1)*(h-horizon);ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x,y+22+i*3);ctx.stroke();}const flame=ctx.createLinearGradient(px,py,px,py+h*.18);flame.addColorStop(0,'#ecffff');flame.addColorStop(.35,'#79dfff');flame.addColorStop(1,'#258aff00');ctx.fillStyle=flame;ctx.beginPath();ctx.moveTo(px-w*.025,py);ctx.lineTo(px,py+h*.2);ctx.lineTo(px+w*.025,py);ctx.fill();ctx.restore();
      }
      kart(px, py, clamp(w / 650, 1.05, 1.4) * (1-flightLift*.1), COLORS[0], options.playerName || '나', true, options.kartDesign, options.kartColor);
      if (speed > 12) {
        const intensity=clamp((speed-12)/20,0,1)*(gate ? .55 : 1), count=boosted?26:14;
        ctx.lineWidth=boosted?2:1.2;
        for(let i=0;i<count;i++){
          const side=i%2?1:-1,phase=((i*.173+distance*.095)%1),near=phase*phase;
          const y=horizon+near*(h-horizon),x=w*.5+side*w*(.34+near*.25);
          ctx.strokeStyle=`rgba(220,252,255,${intensity*(boosted?.72:.45)})`;
          ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+side*(4+near*12),y+8+near*(boosted?96:62));ctx.stroke();
        }
      }
      if (elapsed < hitUntil || elapsed < slipUntil) {
        ctx.fillStyle = elapsed < slipUntil ? '#ffe69a19' : '#ff706319'; ctx.fillRect(0,0,w,h);
      }
      for (const fx of effects.slice(-1)) { const life = (fx.until - elapsed) / .9; ctx.globalAlpha = clamp(life, 0, 1); ctx.fillStyle = fx.color; ctx.font = `900 ${Math.min(32,w/14)}px 'Black Han Sans'`; ctx.textAlign = 'center'; ctx.fillText(fx.text, w/2, h*.45 - (1-life)*35); ctx.globalAlpha = 1; }
    }
    function updateProjectiles() {
      for (const shot of missilesInFlight) if (elapsed-shot.start >= .72) {
        const target=opponents.find(o=>o.id===shot.targetId);
        if (target) { if (!shot.visualOnly) { if (elapsed < (target.shieldUntil || 0)) target.shieldUntil=0; else { if (shot.kind === 'cannon') target.skidUntil=elapsed+1.1; else target.slowUntil=elapsed+2.5;target.hitUntil=elapsed+1.6; } }
          impacts.push({at:target.distance,lane:target.lane,targetId:target.id,until:elapsed+.55});
          if (!shot.visualOnly) options.onEvent?.({ kind: 'hit', targetId: target.id });
          effects.push({text:`${target.name} HIT!`,until:elapsed+.9,color:'#ffb693'}); }
      }
      missilesInFlight=missilesInFlight.filter(shot=>elapsed-shot.start<.72);
      impacts=impacts.filter(impact=>impact.until>elapsed);
      bananas=bananas.filter(b=>b.until>elapsed);
    }
    function frame(now) {
      if (!playing) return;
      if (now + FRAME_TOLERANCE < nextDrawAt) { raf = requestAnimationFrame(frame); return; }
      // Keep a 60 Hz deadline without dropping a refresh that arrived slightly early.
      nextDrawAt = Math.max(nextDrawAt + FRAME_INTERVAL, now + FRAME_INTERVAL - FRAME_TOLERANCE);
      const delta = document.hidden ? 0 : Math.min(1, Math.max(0, (now - previous) / 1000));
      previous = now;
      if (renderScale > .65 && !document.hidden) {
        // Reduce the canvas pixel count after repeated missed frames. Keep the
        // new size for the race to avoid reallocating the backing buffer repeatedly.
        slowFrames = delta >= .024 ? slowFrames + 2 : Math.max(0, slowFrames - 1);
        if (slowFrames >= 8) {
          renderScale = renderScale === 1 ? .8 : .65;
          slowFrames = 0;
          resize();
        }
      }
      // Integrate in small steps so a slow frame does not skip collisions or
      // discard most elapsed time. Long interruptions are deliberately capped.
      let remaining = delta;
      while (remaining > 0.000001 && playing) {
        const dt = Math.min(.05, remaining);
        remaining -= dt;
        update(dt);
      }
      if (playing) { if (!document.hidden) draw(); raf = requestAnimationFrame(frame); }
    }
    function update(dt) {
      elapsed += dt;
      boostVisual += ((elapsed < boostUntil ? 1 : 0) - boostVisual) * Math.min(1, dt * 4);
      const oldLane = lane;
      const step = dt * 1.28 * (elapsed < slipUntil ? .45 : 1);
      const driveSteer = laneTarget == null ? steer : Math.sign(laneTarget - lane);
      lane = clamp(laneTarget == null ? lane + driveSteer * step +
        (elapsed < slipUntil ? Math.sin(elapsed * 27) * dt * .28 : 0)
        : lane + clamp(laneTarget - lane, -step, step), -.88, .88);
      if (laneTarget != null && Math.abs(laneTarget - lane) < .001) laneTarget = null;
      lean += (driveSteer - lean) * Math.min(1, dt * 7);
      if (speed > 14 && Math.abs(steer) > .5 && elapsed >= slipUntil) {
        driftTime += dt;
        if (driftTime >= .45 && driftTime - dt < .45) options.onEvent?.({ kind: 'drift', distance: Math.round(distance) });
        if (driftTime >= .45) charge = Math.min(3, charge + dt * .22);
      } else driftTime = 0;
      const offRoad = Math.abs(lane) > .79 && elapsed >= shieldUntil && elapsed >= flightUntil;
      if (offRoad && !wasOffRoad) { effects.push({ text: '노견! 감속', until: elapsed + .8, color: '#ffda9b' }); options.onEvent?.({ kind: 'offroad', distance: Math.round(distance) }); }
      wasOffRoad = offRoad;
      if (mode === 'multi') {
        if (!finished) distance = Math.min(total, distance + speed * dt);
        crossGate(); updateProjectiles();
        if (elapsed - progressAt > .2) { progressAt = elapsed; onProgress(getState()); }
        effects = effects.filter(fx => fx.until > elapsed);
        return;
      }
      const normalTarget = gate ? 43 : elapsed < boostUntil ? 63 : elapsed < draftUntil ? 46 : 43;
      const target = elapsed < flightUntil ? 82 : elapsed < slowUntil ? 14 : elapsed < slipUntil ? Math.min(normalTarget, 34.5) : normalTarget;
      speed += (target - speed) * Math.min(1, dt * 2.8);
      if (speed > 14 && Math.abs(lean) > .3) charge = Math.min(3, charge + Math.abs(lane - oldLane) * .45);
      const before = distance;
      distance = Math.min(total, distance + speed * (offRoad ? .66 : 1) * dt);
      for (let i = afterDistance(course, before); i < course.length && course[i].at <= distance; i++) {
        const event = course[i];
        if (gateSafeEvent(event) || Math.abs(lane - event.lane) > (event.kind === 'box' ? .36 : .28)) continue;
        if (hazard(event) && elapsed >= flightUntil && elapsed >= hitUntil && elapsed >= shieldUntil) {
          obstaclesHit++; hitUntil = elapsed + 1.1; slipUntil = Math.max(slipUntil, elapsed + 1);
          effects.push({ text: '끼이익! 미끄러짐', until: elapsed + .9, color: '#ffaaa4' });
          options.onEvent?.({ kind: event.kind === 'banana' ? 'banana_hit' : 'hit', distance: event.at });
        } else if (event.kind === 'pad') {
          padsTaken++; boostUntil = Math.max(boostUntil, elapsed) + 1.6;
          effects.push({ text: 'SPEED PAD!', until: elapsed + .9, color: '#8bf2ff' });
          options.onEvent?.({ kind: 'pad', distance: event.at });
        } else if (event.kind === 'star' || event.kind === 'coin') {
          starsTaken++; charge = Math.min(3, charge + 1);
          effects.push({ text: charge >= 3 ? '부스트 준비! 3/3' : `${event.kind === 'coin' ? '코인' : '스타'} · 부스트 +1 (${Math.floor(charge)}/3)`, until: elapsed + 1.2, color: '#ffe36c' });
          options.onEvent?.({ kind: 'star', distance: event.at });
        } else if (event.kind === 'box' && !heldItem) {
          boxCount++;
          heldItem = boxCount % 10 === 0 ? 'skyrocket' : ['banana','missile','ice','shield','cannon'][(boxCount - 1 - Math.floor(boxCount / 10)) % 5];
          effects.push({ text: `${heldItem.toUpperCase()}!`, until: elapsed + .9, color: '#ffe36c' });
          options.onEvent?.({ kind: 'box', item: heldItem, distance: event.at });
        }
      }
      if (mode === 'solo') for (const o of ai) {
        const old = o.distance;
        if (o.frozenUntil && elapsed >= o.frozenUntil) { o.frozenUntil = 0; effects.push({ text: `${o.name} 해동!`, until: elapsed + .8, color: '#c4f6ff' }); }
        const catchup = clamp((distance - o.distance) / 85, -1.5, 2.2);
        const comBoost = elapsed > 8 && ((elapsed + o.slot * 2.9) % 21) < 2.6 ? 6 : 0;
        o.distance = Math.min(total, o.distance + (elapsed < (o.slowUntil || 0) ? 13 : (o.base + catchup + comBoost) * (elapsed < (o.skidUntil || 0) ? .8 : 1)) * dt);
        if(o.distance>=total&&!o.finishedAt){o.finishedAt=elapsed;o.finished=true;}
        const targetLane = clamp(o.homeLane + Math.sin(elapsed * .45 + o.slot * 1.7) * .23,-.72,.72);
        o.lane += (targetLane-o.lane)*Math.min(1,dt*.8);
        for (const banana of bananas) if (banana.owner !== o.id && banana.at > old && banana.at <= o.distance && Math.abs(o.lane - banana.lane) < .3 && elapsed >= (o.hitUntil || 0)) {
          o.skidUntil = elapsed + 1; o.hitUntil = elapsed + 1.1; banana.until = 0;
          effects.push({ text: `${o.name} 미끄러짐!`, until: elapsed + .9, color: '#ffe36c' });
        }
        for (let i = afterDistance(courseBananas, old); i < courseBananas.length && courseBananas[i].at <= o.distance; i++) {
          if (Math.abs(o.lane - courseBananas[i].lane) < .3 && elapsed >= (o.hitUntil || 0)) {
            o.skidUntil = elapsed + 1;
            o.hitUntil = elapsed + 1.1;
          }
        }
        if (elapsed >= flightUntil && distance > 40 && Math.abs(o.distance-distance) < 3.5 && Math.abs(o.lane-lane) < .18 &&
          (Math.abs(o.distance-distance) >= .8 || Math.abs(lane-oldLane) > .015) && elapsed >= hitUntil && elapsed >= (o.hitUntil || 0)) {
          hitUntil=elapsed+1.1; slipUntil=elapsed+1;
          lane=clamp(lane+(o.lane<=lane ? .11 : -.11),-.88,.88);
          o.hitUntil=elapsed+1.1; o.skidUntil=elapsed+1;
          effects.push({text:'끼이익! 미끄러짐',until:elapsed+.9,color:'#ffb69c'});
          options.onEvent?.({kind:'contact',distance:Math.round(distance),target:o.id});
        }
      }
      const slipstream = ai.some(o => o.distance-distance > 9 && o.distance-distance < 48 && Math.abs(o.lane-lane) < .2);
      draftTime = slipstream ? draftTime + dt : 0;
      if (draftTime > 1.5) draftUntil = elapsed + .5;
      updateProjectiles();
      if (!question && questionIndex < QUESTION_MARKS.length * laps && distance >= Math.floor(questionIndex / QUESTION_MARKS.length) * TOTAL + QUESTION_MARKS[questionIndex % QUESTION_MARKS.length]) {
        questionIndex++; nextQuestion();
      }
      crossGate();
      if (elapsed - progressAt > .2) { progressAt = elapsed; onProgress(getState()); }
      effects = effects.filter(fx => fx.until > elapsed);
      if (distance >= total) {
        finished = true; playing = false;
        const state = getState(); onFinish(state); return;
      }
    }
    function start() { if (playing || finished) return; if (!deck.length && deckIndex === 0) shuffle(); playing = true; previous = performance.now(); draw(); raf = requestAnimationFrame(frame); }
    function stop() { playing = false; cancelAnimationFrame(raf); }
    function pause() { if (mode === 'solo' && playing) { stop(); return true; } return false; }
    function resume() { if (mode !== 'solo' || playing || finished || destroyed) return; playing = true; previous = performance.now(); nextDrawAt = 0; raf = requestAnimationFrame(frame); }
    function destroy() { stop(); destroyed = true; observer?.disconnect(); window.removeEventListener('resize', resize); document.removeEventListener('visibilitychange', onVisibilityChange); }
    function setSteer(value) { steer = clamp(value, -1, 1); if (steer) laneTarget=null; }
    function setProgress(value) { distance = clamp(Number(value) || 0, 0, total); draw(); }
    function setRemoteState(kart) {
      if (!kart) return;
      if (!remoteInitialized) { lane = clamp(Number(kart.lane) || 0, -.88, .88); remoteInitialized = true; }
      distance = clamp(Number(kart.distance) || 0, 0, total);
      speed = Math.max(0, (Number(kart.speed) || 0) / 3.6);
      charge = clamp(Number(kart.charge) || 0, 0, 3);
      boostStock = Math.max(0, Number(kart.boostStock) || 0);
      missiles = Math.max(0, Number(kart.missiles) || 0);
      shields = Math.max(0, Number(kart.shields) || 0);
      heldItem = kart.heldItem || '';
      boostUntil = kart.boosted ? elapsed + 1.2 : 0;
      shieldUntil = kart.shielded ? elapsed + 1.2 : 0;
      slipUntil = kart.slipping ? elapsed + 1.2 : 0;
      hitUntil = kart.hit ? elapsed + 1.1 : 0;
      if (kart.lastCue?.kind !== 'missile') playCue(kart.lastCue);
      finished = Boolean(kart.finishedAt);
      if (kart.finishedAt) speed = 0;
      if (!playing || kart.finishedAt) draw();
    }
    function playCue(cue) {
      if (!cue?.kind || !Number.isFinite(cue.at)) return;
      const key = `${cue.from || options.playerId || 'me'}:${cue.kind}:${cue.at}`;
      if (seenCues.has(key)) return;
      seenCues.add(key);
      if (seenCues.size > 40) seenCues = new Set([key]);
      if (cue.kind === 'missile' && cue.target) {
        const target = opponents.find(o => o.id === cue.target);
        if (target) missilesInFlight.push({ targetId: target.id, start: elapsed, from: distance, to: target.distance, visualOnly: true });
      }
      if (cue.kind === 'missile_hit' || cue.kind === 'shield_block' || cue.kind === 'banana_hit' || cue.kind === 'contact') {
        impacts.push({ at: distance + 12, lane, until: elapsed + .55 });
        hitUntil = Math.max(hitUntil, elapsed + .7);
        if (cue.kind === 'banana_hit' || cue.kind === 'contact') slipUntil = Math.max(slipUntil, elapsed + .9);
      }
    }
    return { start, stop, pause, resume, destroy, answer, useItem, useWeapon, setSteer, setOpponents, setProgress, setRemoteState, setGateQuestion, selectGateLane, retryGate, playCue, getState, draw, get question() { return question; } };
  }
  window.GrammarKart = { createRace: makeRace, paintPreview, paintShowcase, distance: TOTAL, course: COURSE, questionMarks: QUESTION_MARKS, courseCenter, getLessonQuestionIds: lesson => lessonQuestions(lesson).map(q => q.id) };
})();
