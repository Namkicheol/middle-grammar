from playwright.sync_api import sync_playwright
import re, json, time
from pathlib import Path
import os

origin=os.getenv('MG_QA_ORIGIN','http://127.0.0.1:8787')
artifacts=Path(os.getenv('MG_QA_ARTIFACTS','/tmp/mg-gp-qa-1219')); artifacts.mkdir(parents=True,exist_ok=True)
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('MG_BROWSER','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),headless=True)
 teacher=b.new_context(viewport={'width':1024,'height':700}).new_page()
 errors=[]
 teacher.on('pageerror',lambda e:errors.append(str(e)))
 teacher.goto(origin+'/multiplayer/')
 teacher.get_by_role('button',name='교사 로그인 · 메뉴').click()
 teacher.get_by_role('button',name='문법 레이싱 Grammar Grand Prix',exact=False).click()
 teacher.get_by_role('button',name='게임방 만들기').click()
 teacher.locator('[data-action="start-room"]').wait_for(timeout=15000)
 print('teacher room',teacher.locator('body').inner_text()[:1900])
 code=re.search(r'\b\d{6}\b',teacher.locator('body').inner_text()).group()
 students=[]
 routed_sockets={}
 try:
  for nick,viewport in (('QA-레이서-A',{'width':610,'height':490}),('QA-레이서-B',{'width':1200,'height':800})):
   context=b.new_context(viewport=viewport)
   page=context.new_page()
   def connect_socket(socket, student=page):
    socket.connect_to_server()
    routed_sockets[student]=socket
   page.route_web_socket(re.compile(r"/ws\?ticket="),connect_socket)
   page.on('pageerror',lambda e:errors.append(str(e)))
   page.goto(origin+'/multiplayer/?join=1')
   page.locator('#room-code').fill(code)
   page.locator('#nickname').fill(nick)
   page.get_by_role('button',name='게임방 참가하기').click()
   page.wait_for_timeout(500)
   print('student',nick,page.locator('body').inner_text()[:850])
   students.append(page)
  teacher.get_by_role('button',name=re.compile('시작$')).click()
  frames=[]
  for page in students:
   page.locator('#kart-race-frame').wait_for(timeout=20000)
   frame=page.frame_locator('#kart-race-frame')
   frame.locator('#track').wait_for(timeout=20000)
   frames.append(frame)
   box=page.locator('#kart-race-frame').bounding_box()
   assert box and box['x']==0 and box['y']==0 and box['width']==page.viewport_size['width'] and box['height']==page.viewport_size['height'], box
   assert page.evaluate('window.scrollY')==0
   print('full viewport iframe',page.viewport_size,box,flush=True)
  print('start', [f.locator('body').inner_text()[:400] for f in frames])
  # Wait for a checkpoint question through the real server clock.
  bank=json.load(open(Path(__file__).resolve().parents[1]/'multiplayer-worker/src/generated/questions.json'))['units']['g1-l1-be-verb']
  for i,f in enumerate(frames):
   f.locator('#question:not([hidden]) .choices button').first.wait_for(timeout=70000)
   eng=f.locator('#question h2').inner_text()
   ans=next(q['ans'] for q in bank if q['eng']==eng)
   choices=f.locator('#question .choices button[data-choice]')
   pick=next(c for c in choices.all() if (c.get_attribute('data-choice')==ans)==(i==0))
   pick.click()
   assert pick.get_attribute('aria-pressed') in ('true','false')
   print('lane selected',i,eng,'correct' if i==0 else 'wrong',pick.get_attribute('data-choice'),flush=True)
   # Choice remains enabled while the kart approaches the gate. No immediate submit.
   assert pick.is_enabled()
   timer=f.locator('.question-timer').inner_text()
   assert 'm' in timer or '게이트' in timer, timer
   pick.wait_for(state='attached')
   f.locator('#question .choices button.selected-lane').wait_for(timeout=2500)
   assert students[i].evaluate('window.scrollY')==0
   students[i].screenshot(path=str(artifacts/f'multi-gate-{i}.png'))
  headers={'X-Dev-Teacher-Email':'teacher@local.test'}
  def read():
   res=teacher.request.get(origin+'/api/teacher/rooms/'+code+'/state',headers=headers)
   assert res.ok
   value=res.json()
   return value.get('room',value)
  deadline=time.monotonic()+40
  while True:
   v=read()
   players=v['leaderboard']
   if len(players)==2 and all(x.get('answeredCount',0)>=1 for x in players):
    break
   assert time.monotonic()<deadline, f'Timed out waiting for both gate answers: {players}'
   teacher.wait_for_timeout(300)
  print('teacher state keys',list(v))
  players=v['leaderboard']
  print('teacher rankings',[(x.get('nickname'),x.get('rank'),x.get('correctCount'),x.get('score'),x['kart']['distance']) for x in players])
  a=next(x for x in players if x['nickname']=='QA-레이서-A')
  enemy=next(x for x in players if x['nickname']=='QA-레이서-B')
  assert a['correctCount']==1 and enemy['correctCount']==0 and sorted([a['rank'],enemy['rank']])==[1,2] and a['kart']['distance']>0 and enemy['kart']['distance']>0
  assert a['kart']['boostStock']==1 and enemy['kart']['boostStock']==0
  frames[0].locator('#item').wait_for()
  assert frames[0].locator('#item').is_enabled()
  frames[0].locator('#item').click()
  deadline=time.monotonic()+5
  while True:
   now=read()
   boosted=next(x for x in now['leaderboard'] if x['nickname']=='QA-레이서-A')['kart']
   if boosted.get('boosted') and boosted['boostStock']==0: break
   assert time.monotonic()<deadline, boosted
   teacher.wait_for_timeout(150)
  print('boost PASS',boosted,flush=True)
  # Disconnect and reload the first student, retaining the same session.
  students[0].route('**/socket-ticket',lambda route:route.abort())
  assert students[0] in routed_sockets
  routed_sockets[students[0]].close(code=1001,reason='QA network disconnect')
  students[0].locator('#kart-connection-notice .reconnect-panel').wait_for(timeout=10000)
  students[0].context.set_offline(True)
  assert students[0].locator('#kart-race-frame').is_visible()
  assert students[0].evaluate('window.scrollY')==0
  students[0].screenshot(path=str(artifacts/'multi-reconnect-overlay.png'))
  students[0].context.set_offline(False)
  students[0].unroute('**/socket-ticket')
  students[0].reload(wait_until='domcontentloaded')
  students[0].locator('#kart-race-frame').wait_for(timeout=15000)
  students[0].frame_locator('#kart-race-frame').locator('#track').wait_for(timeout=15000)
  students[0].wait_for_timeout(1000)
  now=read()
  assert len(now['leaderboard'])==2
  a2=next(x for x in now['leaderboard'] if x['nickname']=='QA-레이서-A')
  assert a2['correctCount']==a['correctCount'] and a2['kart']['distance']>=a['kart']['distance']
  print('reconnect PASS: same nickname, correct count, progress and two-player ranking')
  teacher.screenshot(path=str(artifacts/'multi-live.png'))

 finally:
  for student in students:
   student.context.set_offline(False)
   student.unroute('**/socket-ticket')
  finish=teacher.locator('[data-action="finish-room"]')
  if finish.count() and finish.is_visible():
   teacher.on('dialog',lambda d:d.accept())
   finish.click()
   teacher.wait_for_timeout(1000)
   print('teacher result',teacher.locator('body').inner_text()[:2000]); teacher.screenshot(path=str(artifacts/'multi-result.png')); assert '결과' in teacher.locator('body').inner_text()
   for student in students:
    student.get_by_text('최종 순위',exact=True).wait_for(timeout=15000)
    assert 'QA-레이서-A' in student.locator('body').inner_text() and 'QA-레이서-B' in student.locator('body').inner_text()
   students[0].screenshot(path=str(artifacts/'multi-student-result.png'))
  print('page errors',errors)
  assert not errors, errors
  b.close()
