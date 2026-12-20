from playwright.sync_api import sync_playwright
import re, json
from pathlib import Path
import os

origin='http://127.0.0.1:8787'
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
 try:
  for nick in ('QA-레이서-A','QA-레이서-B'):
   page=b.new_context(viewport={'width':1024,'height':700}).new_page()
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
  print('start', [f.locator('body').inner_text()[:400] for f in frames])
  # Wait for a checkpoint question through the real server clock.
  bank=json.load(open(Path(__file__).resolve().parents[1]/'multiplayer-worker/src/generated/questions.json'))['units']['g1-l1-be-verb']
  for f in frames:
   f.locator('#question:not([hidden]) .choices button').first.wait_for(timeout=70000)
  for i,f in enumerate(frames):
   eng=f.locator('#question h2').inner_text()
   ans=next(q['ans'] for q in bank if q['eng']==eng)
   choices=f.locator('#question .choices button[data-choice]')
   pick=next(c for c in choices.all() if (c.get_attribute('data-choice')==ans)==(i==0))
   pick.click()
   print('answer',i,eng,'correct' if i==0 else 'wrong')
  teacher.wait_for_timeout(1000)
  headers={'X-Dev-Teacher-Email':'teacher@local.test'}
  def read():
   res=teacher.request.get(origin+'/api/teacher/rooms/'+code+'/state',headers=headers)
   assert res.ok
   value=res.json()
   return value.get('room',value)
  v=read()
  print('teacher state keys',list(v))
  players=v['leaderboard']
  print('teacher rankings',[(x.get('nickname'),x.get('rank'),x.get('correctCount'),x.get('score'),x['kart']['distance']) for x in players])
  a=next(x for x in players if x['nickname']=='QA-레이서-A')
  enemy=next(x for x in players if x['nickname']=='QA-레이서-B')
  assert a['correctCount']==1 and enemy['correctCount']==0 and sorted([a['rank'],enemy['rank']])==[1,2] and a['kart']['distance']>0 and enemy['kart']['distance']>0
  # Disconnect and reload the first student, retaining the same session.
  students[0].context.set_offline(True)
  students[0].wait_for_timeout(1500)
  students[0].context.set_offline(False)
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
  b.close()
