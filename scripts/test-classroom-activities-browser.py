from playwright.sync_api import sync_playwright
from pathlib import Path
from time import monotonic
import os, json, sys, re
origin=os.getenv('MG_QA_ORIGIN','http://127.0.0.1:8787')
artifacts=Path(os.getenv('MG_QA_ARTIFACTS','/tmp/mg-gp-qa-1219'));artifacts.mkdir(exist_ok=True)
headers={'X-Dev-Teacher-Email':'teacher@local.test'}
modes=sys.argv[1:] or ['whack_race','rangers_siege','sentence_blast','boss_battle','bubble_battle','tower_race']
qs=[{'prompt':f'Choose answer {i}.','answer':f'answer-{i}', 'choices':[f'answer-{i}',f'wrong-{i}',f'other-{i}',f'fourth-{i}']} for i in range(1,6)]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('MG_BROWSER','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),headless=True)
 api=p.request.new_context(base_url=origin,extra_http_headers=headers)
 failures=[]
 for mode in modes:
  room=None;context=None;errors=[]
  try:
   resp=api.post('/api/teacher/rooms',data={'mode':mode,'durationSeconds':180,'questionCount':5,'setTitle':'QA real activity','customQuestions':qs,'playStyle':'individual','allowLateJoin':True,'shuffleQuestions':False})
   assert resp.ok,resp.text();room=resp.json()['code']
   context=b.new_context(viewport={'width':610,'height':490})
   page=context.new_page();errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
   socket_routes=[]
   if mode==os.getenv('MG_RECONNECT_MODE'):
    def connect_socket(socket):
     socket.connect_to_server()
     socket_routes.append(socket)
    page.route_web_socket(re.compile(r"/ws\?ticket="),connect_socket)
   page.goto(origin+'/multiplayer/?join=1')
   page.locator('#room-code').fill(room);page.locator('#nickname').fill('QA-Activity')
   page.get_by_role('button',name='게임방 참가하기').click()
   page.get_by_text('선생님을 기다리는 중',exact=True).wait_for(timeout=15000)
   page.locator('#connection-badge[data-state=connected]').wait_for(state="attached", timeout=15000)
   page.wait_for_timeout(600)
   response=api.post(f'/api/teacher/rooms/{room}/start');assert response.ok,response.text()
   page.locator('iframe.classroom-frame').wait_for(timeout=15000)
   f=page.frame_locator('iframe.classroom-frame')
   page.locator('iframe.classroom-frame').wait_for()
   selectors={'whack_race':('.mole .mole-sign','#q-eng'),'rangers_siege':('#opts .opt','#q-eng'),'sentence_blast':('#challenge.show #chips .word','#challenge-eng'),'boss_battle':('#qpop-opts .qopt','#qpop-eng'),'bubble_battle':('#quiz-opts .quiz-opt','#quiz-eng'),'tower_race':('#opts .opt','#q-eng')}
   selector,_=selectors[mode]
   # Trigger the actual eight-shot grammar chance via the normal canvas, never direct quiz methods.
   def shoot_for_quiz():
    canvas=f.locator('#gameCanvas');canvas.wait_for(timeout=20000)
    deadline=monotonic()+35
    shots=0
    while not f.locator(selector).first.is_visible():
     assert monotonic()<deadline,'Bubble grammar chance did not appear'
     state=page.frame(url=lambda url:'mode=bubble' in url).evaluate('({canShoot,shotsTowardQuiz,gameOver})')
     if state['canShoot'] and not state['gameOver']:
      rect=canvas.bounding_box()
      canvas.click(position={'x':max(10,rect['width']*(0.2+0.2*(shots%4))),'y':max(10,rect['height']*.2)})
      shots+=1
     page.wait_for_timeout(150)
    print(mode,'grammar chance via',shots,'canvas clicks',flush=True)
   def state():
    r=api.get(f'/api/teacher/rooms/{room}/state');assert r.ok,r.text()
    return r.json().get('room',r.json())['leaderboard'][0]
   def wait_count(count,correct):
    deadline=monotonic()+10
    while True:
     v=state()
     if v.get('answeredCount',0)>=count:
      assert v.get('answeredCount')==count and v.get('correctCount')==correct,v
      return v
     assert monotonic()<deadline,v
     page.wait_for_timeout(100)
   energy_before=None
   if mode=='rangers_siege':
    child=page.frame(url=lambda url:'grammar-rangers' in url)
    f.locator(selector).first.wait_for(timeout=20000)
    energy_before=child.evaluate('GS.energy')
   for i in (1,2):
    if mode=='bubble_battle':
     if i==2:f.locator(selector).first.wait_for(state='hidden',timeout=10000)
     shoot_for_quiz()
    target=f.locator(selector).filter(has_text=f'answer-{i}' if i==1 else f'wrong-{i}')
    if mode=='whack_race':
     target=f.locator('.mole.up').filter(has_text=f'answer-{i}' if i==1 else f'wrong-{i}')
     expected={f'answer-{i}',f'wrong-{i}',f'other-{i}',f'fourth-{i}'}
     deadline=monotonic()+5
     while not expected.issubset(set(f.locator('.mole.up .mole-sign').all_inner_texts())):
      assert monotonic()<deadline,'All answer moles should be available together'
      page.wait_for_timeout(100)
    target.wait_for(timeout=25000)
    # Snapshot normal activity before answering.
    if i==1 and mode!='whack_race':page.screenshot(path=str(artifacts/f'classroom-{mode}-before.png'))
    if mode=='whack_race':
     child=page.frame(url=lambda url:'whack-grammar' in url)
     child.evaluate("window.qaWhackEvents=[];document.addEventListener('click',e=>window.qaWhackEvents.push({cls:e.target.className,word:e.target.closest('.mole')?.querySelector('.mole-sign')?.textContent,answered,gameRunning,elapsed:performance.now()-qStart}),true)")
     rect=target.locator('.mole-body').bounding_box()
     print('whack target geometry',rect,child.evaluate('({gameRunning,answered,qIdx,elapsed:performance.now()-qStart,question:classroomQuestion})'),flush=True)
     assert rect
     actual_hit=target.locator('.mole-body').evaluate("(el)=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}")
     assert actual_hit,'Mole body overlapped by another element'
     page.mouse.click(rect['x']+rect['width']/2,rect['y']+rect['height']/2)
     print('whack click fired',child.evaluate('({events:window.qaWhackEvents,answered,qIdx})'),flush=True)
    else: target.click()
    v=wait_count(i,1)
    print(mode,'answer',i,v.get('correctCount'),v.get('score'),flush=True)
    if i==1 and mode==os.getenv('MG_RECONNECT_MODE'):
     page.locator('iframe.classroom-frame').evaluate("(el)=>el.dataset.qaRetained='yes'")
     page.route('**/socket-ticket',lambda route:route.abort())
     assert socket_routes
     socket_routes[-1].close(code=1001,reason='QA network interruption')
     page.locator('[data-classroom-connection]:not([hidden])').wait_for(timeout=10000)
     page.screenshot(path=str(artifacts/f'classroom-{mode}-reconnect.png'))
     page.unroute('**/socket-ticket')
     page.locator('[data-classroom-connection]').wait_for(state='hidden',timeout=20000)
     assert page.locator('iframe.classroom-frame').get_attribute('data-qa-retained')=='yes'
     assert state()['correctCount']==1
     print(mode,'live reconnect retained iframe and server count PASS',flush=True)
    if i==1 and mode=='sentence_blast':
     f.locator('#challenge').wait_for(state='hidden',timeout=5000)
     piece=f.locator('#tray .piece').first
     piece.wait_for(timeout=5000)
     board=f.locator('#board')
     rects=[board.bounding_box(),piece.bounding_box()]
     print(mode,'board and tray geometry',rects,flush=True)
     assert all(r and r['y']>=0 and r['y']+r['height']<=490 for r in rects)
     page.screenshot(path=str(artifacts/'classroom-blast-board-and-tray.png'))
     piece.click()
     board.locator('.cell').first.click()
     assert board.locator('.cell.filled').count()>0
     print(mode,'actual block placement PASS',flush=True)
    if i==1 and mode=='rangers_siege':
     assert child.evaluate('GS.energy')>energy_before,(energy_before,child.evaluate('GS.energy'))
     energy=child.evaluate('GS.energy')
     f.locator('.summon-btn').first.click()
     assert child.evaluate('GS.units.filter(x=>x.side==="my"&&!x.dead).length')>=1
     assert child.evaluate('GS.energy')<energy
     print(mode,'energy reward & summon action PASS',flush=True)
   page.screenshot(path=str(artifacts/f'classroom-{mode}-after.png'))
   assert not errors,errors
   fin=api.post(f'/api/teacher/rooms/{room}/finish');assert fin.ok,fin.text()
   page.locator('.student-result-summary').wait_for(timeout=15000)
   assert '최종 순위' in page.locator('body').inner_text()
   assert 'QA-Activity' in page.locator('body').inner_text()
   print(mode,'PASS correct/wrong, server score, final standings, no JS errors',flush=True)
  except Exception as e:
   failures.append((mode,str(e)));print(mode,'FAIL',repr(e),'page errors',errors,flush=True)
   try:page.screenshot(path=str(artifacts/f'classroom-{mode}-failure.png'))
   except:pass
  finally:
   if room:
    try:api.post(f'/api/teacher/rooms/{room}/finish')
    except Exception as e:print(mode,'cleanup error',repr(e),flush=True)
   if context:context.close()
 b.close()
 print('failures',json.dumps(failures,ensure_ascii=False),flush=True)
 if failures:sys.exit(1)
