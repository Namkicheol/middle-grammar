"""Two independent local Chrome/WebKit classroom students on narrow and tablet viewports."""
import os
import sys
import time
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

ORIGIN = os.getenv('MG_QA_ORIGIN', 'http://127.0.0.1:8787')
assert urlsplit(ORIGIN).hostname in ('127.0.0.1', 'localhost'), 'Local classroom QA only'
ARTIFACTS = Path(os.getenv('MG_MOBILE_CHILD_ARTIFACTS', '/tmp/mg-mobile-child-qa'))
ARTIFACTS.mkdir(parents=True, exist_ok=True)
VIEWPORTS = [(400, 576), (393, 852), (768, 1024), (1024, 768), (852, 393)]
MODES = sys.argv[1:] or ['bubble_battle', 'tower_race', 'rangers_siege']
QUESTIONS = [{'prompt': f'He ___ my teacher. ({i})', 'answer': 'is',
              'choices': ['are', 'is', 'am', 'be']} for i in range(1, 7)]


def wait_until(predicate, page, timeout=15):
    end = time.monotonic() + timeout
    while not predicate():
        assert time.monotonic() < end, 'Condition did not become true'
        page.wait_for_timeout(100)


def check_targets(child, selector, viewport):
    result = child.locator(selector).evaluate_all('''els => els.map(e=>{
      const r=e.getBoundingClientRect(), hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      return {text:e.innerText,w:r.width,h:r.height,x:r.x,y:r.y,right:r.right,bottom:r.bottom,
              iw:innerWidth,ih:innerHeight,hit:e.contains(hit),hitName:hit?.tagName,hitId:hit?.id,hitClass:hit?.className,fg:getComputedStyle(e).color,bg:getComputedStyle(e).backgroundColor};
    })''')
    assert len(result) == 4, (viewport, result)
    assert all(v['x']>=-1 and v['y']>=-1 and v['right']<=v['iw']+1 and v['bottom']<=v['ih']+1 and v['w']>=44 and v['h']>=44 and v['hit'] for v in result), (viewport, result)
    assert all(v['fg']!=v['bg'] for v in result), result


def bubble_chance(page, child):
    canvas = child.locator('#gameCanvas')
    deadline = time.monotonic() + 45
    shots=0
    while not child.locator('#quiz-opts .quiz-opt').first.is_visible():
        assert time.monotonic() < deadline, 'Bubble grammar chance did not appear'
        if child.evaluate('canShoot && !gameOver'):
            r=canvas.bounding_box()
            canvas.tap(position={'x':r['width']*(.2+(.2*(shots%4))), 'y':r['height']*.2})
            shots += 1
        page.wait_for_timeout(100)
    assert shots >= 8, shots
    return shots


with sync_playwright() as p:
    browsers = [p.chromium.launch(headless=True), p.webkit.launch(headless=True)]
    api = p.request.new_context(base_url=ORIGIN, extra_http_headers={'X-Dev-Teacher-Email':'teacher@local.test'})
    for mode in MODES:
        response=api.post('/api/teacher/rooms',data={'mode':mode,'durationSeconds':180,'questionCount':6,
             'setTitle':'Mobile classroom QA','customQuestions':QUESTIONS,'playStyle':'individual','allowLateJoin':True,'shuffleQuestions':False})
        assert response.ok,response.text(); room=response.json()['code']
        contexts=[];pages=[];errors=[]
        def teacher_state():
            r=api.get(f'/api/teacher/rooms/{room}/state');assert r.ok,r.text()
            return r.json().get('room',r.json())
        def player(name):
            return next(v for v in teacher_state()['leaderboard'] if (v.get('nickname') or v.get('name'))==name)
        try:
            for i,browser in enumerate(browsers):
                ctx=browser.new_context(viewport={'width':400,'height':576},has_touch=True,is_mobile=True);contexts.append(ctx)
                page=ctx.new_page();pages.append(page)
                page.on('pageerror',lambda error:errors.append(str(error)))
                page.goto(ORIGIN+'/multiplayer/?join=1')
                page.locator('#room-code').fill(room);page.locator('#nickname').fill(f'qa-mobile-{i}')
                page.get_by_role('button',name='게임방 참가하기').tap()
                page.locator('#connection-badge[data-state=connected]').wait_for(state='attached',timeout=20000)
            start=api.post(f'/api/teacher/rooms/{room}/start');assert start.ok,start.text()
            children=[]
            for page in pages:
                page.locator('iframe.classroom-frame').wait_for(timeout=25000)
                child=page.frame(url=lambda url:'classroom=1' in url);assert child
                children.append(child)
            selector='#quiz-opts .quiz-opt' if mode=='bubble_battle' else '#opts .opt'
            for i,(page,child) in enumerate(zip(pages,children)):
                if mode=='bubble_battle':
                    assert not child.locator('#start-screen').is_visible()
                    print(mode,'browser',i,'shots',bubble_chance(page,child),flush=True)
                else:child.locator(selector).first.wait_for(timeout=30000)
                question_visible_at=time.monotonic()
                page.locator('[data-classroom-connection]').wait_for(state='hidden',timeout=15000)
                for w,h in VIEWPORTS:
                    page.set_viewport_size({'width':w,'height':h});page.wait_for_timeout(140)
                    if i==0:page.screenshot(path=str(ARTIFACTS/f'{mode}-chrome-{w}x{h}.png'))
                    check_targets(child,selector,(w,h))
                    if mode=='rangers_siege':
                        assert child.locator('#field').is_visible()
                        for s in ['#classroom-dock-tabs button','#summon-bar .summon-btn']:
                            vals=child.locator(s).evaluate_all('els=>els.map(e=>{const r=e.getBoundingClientRect();return [r.height,r.bottom,innerHeight]})')
                            assert all(v[0]>=44 and v[1]<=v[2]+1 for v in vals),(w,h,s,vals)
                # WebKit submits in tablet landscape, Chromium on the short phone.
                w,h=(400,576) if i==0 else (1024,768)
                page.set_viewport_size({'width':w,'height':h});page.wait_for_timeout(100)
                # Opposite responses, actual touch against independent browser engines.
                child.locator(selector).filter(has_text='is' if i==0 else 'are').tap(timeout=10000)
                response_seen_ms=(time.monotonic()-question_visible_at)*1000
                wait_until(lambda:player(f'qa-mobile-{i}').get('answeredCount')==1,page)
                if mode=='bubble_battle':
                    measured=player(f'qa-mobile-{i}').get('averageResponseTimeMs')
                    assert measured is not None and measured<=response_seen_ms+2500,(measured,response_seen_ms)
                    print('bubble visible-ms',round(response_seen_ms),'server answer-ms',measured,flush=True)
            a=player('qa-mobile-0');b=player('qa-mobile-1')
            assert a['correctCount']==1 and b['correctCount']==0,(a,b)
            assert a['score']>b['score'],(a,b)
            print(mode,'scores',a['score'],b['score'],'response ms',a.get('averageResponseTimeMs'),b.get('averageResponseTimeMs'),flush=True)
            if mode=='tower_race':
                # Reload after the next actual question is presented; parent-backed native snapshot must survive.
                for i in (0,1):
                    child=children[i];page=pages[i]
                    wait_until(lambda:child.locator('#q-eng').inner_text().endswith('(2)'),page)
                    floor=child.locator('#floor-num').inner_text();hearts=child.locator('#hearts').inner_text()
                    assert floor==('1' if i==0 else '0') and hearts.count('❤️')==(3 if i==0 else 2),(floor,hearts)
                    page.reload();page.locator('iframe.classroom-frame').wait_for(timeout=25000)
                    child=page.frame(url=lambda url:'classroom=1' in url);child.locator(selector).first.wait_for(timeout=25000)
                    assert child.locator('#floor-num').inner_text()==floor and child.locator('#hearts').inner_text()==hearts,(floor,hearts)
                    assert player(f'qa-mobile-{i}')['score']==(a if i==0 else b)['score']
                    print('tower refresh native floor/hearts',i,floor,hearts,flush=True)
            if mode=='rangers_siege':
                page=pages[0];child=children[0]
                child.locator('#summon-bar .summon-btn').first.tap();wait_until(lambda:child.evaluate("GS.units.some(u=>u.side==='my')"),page)
                child.locator('#classroom-dock-tabs [data-dock=action]').tap();assert child.locator('#summon-bar .upgrade-btn').first.is_visible()
                child.locator('#classroom-dock-tabs [data-dock=tower]').tap();assert child.locator('#tower-bar .tower-btn').first.is_visible()
                assert child.locator('#qcard').is_visible() and child.locator('#field').is_visible()
                print('rangers summon and both upgrade views remain accessible',flush=True)
            fin=api.post(f'/api/teacher/rooms/{room}/finish');assert fin.ok,fin.text()
            for page in pages:
                page.wait_for_function("document.body.innerText.includes('게임 결과') || document.body.innerText.includes('챔피언') || document.body.innerText.includes('최종 순위')",timeout=20000)
            assert not errors, errors
            print('PASS',mode,'two engines, five viewports, touch, score, finish',flush=True)
        finally:
            try:api.post(f'/api/teacher/rooms/{room}/finish')
            except Exception as err:print('room cleanup:',err,flush=True)
            for context in contexts:context.close()
    for browser in browsers:browser.close()
