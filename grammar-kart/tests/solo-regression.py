"""Run against a local server: python3 grammar-kart/tests/solo-regression.py [port]."""
import sys
from playwright.sync_api import sync_playwright

port = int(sys.argv[1]) if len(sys.argv) > 1 else 8767
with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
    page = browser.new_page()
    page.add_init_script('''(() => {
      let now = 0, queue = new Map(), id = 0;
      performance.now = () => now;
      window.requestAnimationFrame = cb => { queue.set(++id, cb); return id; };
      window.cancelAnimationFrame = key => queue.delete(key);
      window.advanceFast = ms => { for (let t = 0; t < ms; t += 1000) { now += 1000; const jobs = [...queue.values()]; queue.clear(); jobs.forEach(cb => cb(now)); } };
      window.advanceRace = ms => { for (let t = 0; t < ms; t += 50) { now += 50; const jobs = [...queue.values()]; queue.clear(); jobs.forEach(cb => cb(now)); } };
    })()''')
    page.goto(f'http://127.0.0.1:{port}/grammar-kart/', wait_until='domcontentloaded')
    result = page.evaluate('''() => {
      const assert = (v, m) => { if (!v) throw new Error(m); };
      const state = () => GrammarKartApp.race.getState();
      const normalize = s => String(s).trim().toLowerCase().replace(/[.!?\s]+/g,'');
      GAME_QUESTIONS['g1-l1'].questions=GAME_QUESTIONS['g1-l1'].questions.filter(q=>q.type!=='input' && q.opts?.length===4);
      let answers = [];
      GrammarKartApp.mount({ mode:'solo', lesson:'g1-l1', autoStart:false, onAnswer:r=>answers.push(r) });
      GrammarKartApp.race.start(); advanceRace(2000);
      window.dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowRight', bubbles:true}));
      advanceRace(300); window.dispatchEvent(new Event('blur'));
      let before = state(); advanceRace(5000); let stopped = state();
      assert(before.distance === stopped.distance && before.elapsed === stopped.elapsed, 'blur did not freeze race');
      assert(!document.querySelector('.race-pause').hidden, 'pause prompt missing');
      document.querySelector('.race-pause button').click(); advanceRace(500);
      let after = state(); assert(after.elapsed - before.elapsed < 1, 'time jumped after resume');
      document.querySelector('#race-pause-button').click(); before=state(); advanceRace(2000);
      assert(state().elapsed===before.elapsed && state().distance===before.distance,'manual pause did not stop race');
      document.querySelector('.race-pause button').click();
      let lane = after.lane; advanceRace(500); assert(Math.abs(state().lane - lane) < .02, 'held steering survived blur');
      GrammarKartApp.race.setProgress(449); advanceRace(100);
      assert(GrammarKartApp.race.question, 'question did not appear');
      document.dispatchEvent(new KeyboardEvent('keydown', {key:'1', bubbles:true})); advanceRace(1000);
      assert(state().answerLane === 0, '1 did not move to lane A');
      assert(answers.length === 0, 'answered before gate');
      window.dispatchEvent(new Event('blur')); before=state(); advanceRace(3000);
      assert(state().distance === before.distance && answers.length === 0, 'gate advanced while paused');
      document.querySelector('.race-pause button').click(); advanceRace(10000);
      assert(answers.length === 1, 'gate answer was not adjudicated exactly once');
      // Select a known wrong lane for the next question by clicking the actual option.
      for(let i=0;i<120 && !GrammarKartApp.race.question;i++) advanceRace(100);
      const wrong=GrammarKartApp.race.question;
      assert(wrong,'next gate question absent');
      const wrongOption=Array.from(document.querySelectorAll('.choices button')).find(b=>normalize(b.dataset.answer)!==normalize(wrong.ans));
      wrongOption.click(); advanceRace(10000);
      assert(answers.some(a=>!a.correct),'wrong gate answer missing');
      // Answer a fresh gate correctly and use the Space control.
      GrammarKartApp.mount({mode:'solo',lesson:'g1-l1',autoStart:false,onAnswer:r=>answers.push(r)});
      GrammarKartApp.race.start(); GrammarKartApp.race.setProgress(449);
      for(let i=0;i<60 && !GrammarKartApp.race.question;i++) advanceRace(100);
      const correct=GrammarKartApp.race.question;
      const correctOption=Array.from(document.querySelectorAll('.choices button')).find(b=>normalize(b.dataset.answer)===normalize(correct.ans)); assert(correctOption,JSON.stringify({correct,buttons:[...document.querySelectorAll('.choices button')].map(b=>b.dataset.answer)})); correctOption.click();
      advanceRace(10000);
      assert(state().boostStock>0,'correct answer boost not earned');
      document.dispatchEvent(new KeyboardEvent('keydown',{key:' ',code:'Space',bubbles:true}));
      assert(state().boosted && state().boostStock===0,'Space did not use earned boost');
      let finished = null;
      GrammarKartApp.mount({mode:'solo', lesson:'g1-l1', laps:5, autoStart:false, onFinish:s=>finished=s});
      GrammarKartApp.race.start();
      for (let i=0; i<500 && !finished; i++) advanceFast(1000);
      assert(finished && finished.distance === finished.total && finished.total === GrammarKart.distance * 5, 'five-lap race did not finish');
      GrammarKartApp.showMenu();
      const maps=[...document.querySelectorAll('[data-map]')].map(b=>b.dataset.map);
      const designs=[...document.querySelectorAll('[data-design]')].map(b=>b.dataset.design);
      assert(maps.length===7 && designs.length===9,'setup options missing');
      for (let i=0;i<designs.length;i++){
        GrammarKartApp.mount({mode:'solo',lesson:'g1-l1',laps:5,map:maps[i%maps.length],kartDesign:designs[i],autoStart:false});
        GrammarKartApp.race.start();advanceRace(2000);
        assert(state().distance>0 && state().standings.some(r=>r.me && r.design===designs[i]),'map/driver smoke failed');
      }
      return {maps:maps.length,designs:designs.length,before, after, answers, finish:{distance:finished.distance,total:finished.total,elapsed:finished.elapsed,asked:finished.asked}};
    }''')
    print('PASS: pause, no time jump, steering release, lane selection and gate adjudication', result['answers'], result['finish'], 'map/driver smoke:', result['maps'],result['designs'])
    browser.close()
