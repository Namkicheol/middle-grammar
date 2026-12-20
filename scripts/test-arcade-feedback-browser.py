from playwright.sync_api import sync_playwright
from pathlib import Path
import os
base='http://127.0.0.1:8767'
artifacts=Path(os.getenv('MG_QA_ARTIFACTS','/tmp/mg-gp-qa-1219')); artifacts.mkdir(parents=True,exist_ok=True)
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('MG_BROWSER','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),headless=True)
 page=b.new_page(viewport={'width':610,'height':490})
 page.goto(base+'/multiplayer/picture-word/')
 page.get_by_role('button',name='혼자 시작하기').click()
 page.locator('#solo-seconds').select_option('45')
 page.route('**/assets/s*.webp',lambda route:route.abort())
 page.locator('[data-stage="1"]').click()
 page.get_by_text('그림을 불러오지 못했어요.').wait_for(timeout=15000)
 assert page.get_by_text('대기 중',exact=True).is_visible()
 page.screenshot(path=str(artifacts/'picture-error.png'))
 page.unroute('**/assets/s*.webp')
 page.evaluate("() => { const decode=Image.prototype.decode; Image.prototype.decode=function(){return Promise.all([decode.call(this),new Promise(resolve=>setTimeout(resolve,1600))]);}; }")
 page.get_by_role('button',name='그림 다시 불러오기').click()
 page.get_by_text('그림 준비 중…').wait_for()
 page.wait_for_timeout(800)
 assert page.get_by_text('대기 중',exact=True).is_visible()
 assert page.locator('.photo-grid').count()==0
 page.locator('.photo-grid').wait_for(timeout=15000)
 assert page.locator('#timer').inner_text() in ('45초','44초')
 page.screenshot(path=str(artifacts/'picture-after.png'))
 print('picture-word image failure, retry, clock start PASS')
 page.goto(base+'/tower/?unit=g1-l1-general-verb')
 page.locator('#card-free').click()
 page.locator('#gate-go').click()
 page.locator('#opts .opt').first.wait_for(timeout=10000)
 ans=page.evaluate('GS.cur.ans')
 wrong=next(c for c in page.locator('#opts .opt').all() if c.get_attribute('data-answer')!=ans)
 wrong.click()
 page.locator('#fb-next').wait_for(timeout=5000)
 prev=page.locator('#q-eng').inner_text()
 assert ans in page.locator('#fb-txt').inner_text()
 page.wait_for_timeout(3000)
 assert page.locator('#q-eng').inner_text()==prev
 page.screenshot(path=str(artifacts/'tower-wrong.png'))
 page.locator('#fb-next').click()
 page.wait_for_timeout(1000)
 assert page.locator('#fb-next').is_hidden()
 print('tower wrong feedback hold and continue PASS')
 page.goto(base+'/sentence-blast/?unit=g1-l1-be-verb')
 page.locator('#board .cell').first.wait_for()
 # deterministic geometry test using real page DOM and app state; force a horizontal 3-cell shape.
 page.evaluate("tray[0].shape=SHAPES[2]; selected=0; renderTray();")
 page.locator('#board .cell').nth(7).hover()
 assert page.locator('#placement-status').inner_text()=='보드 밖으로 나가는 칸이 있어요.'
 assert page.locator('#board .cell.bad').count()>0
 page.locator('#board .cell').nth(0).hover()
 assert page.locator('#board .cell.preview').count()==3
 page.screenshot(path=str(artifacts/'blast-preview.png'))
 page.locator('#board .cell').nth(0).click()
 assert page.locator('#board .cell.filled').count()==3
 page.evaluate("tray[1].shape=SHAPES[0];selected=1;renderTray()")
 page.locator('#board .cell').nth(0).hover()
 assert page.locator('#placement-status').inner_text()=='이미 놓인 블록과 겹쳐요.'
 print('blast edge/overlap preview and click placement PASS')
 page.locator('#tray .piece').nth(1).drag_to(page.locator('#board .cell').nth(8))
 print('blast filled after drag',page.locator('#board .cell.filled').count())
 assert page.locator('#board .cell.filled').count()==4
 print('blast first-column mouse drop PASS')
 page.goto(base+'/grammar-rangers/?unit=g1-l1-be-verb',wait_until='domcontentloaded')
 page.locator('#opts .opt').first.wait_for(timeout=15000)
 energy_before=page.evaluate('GS.energy')
 answer=page.evaluate('GS.cur.ans')
 choices=page.locator('#opts .opt').all()
 next(option for option in choices if option.inner_text()==answer).click()
 assert page.evaluate('GS.correct')==1 and page.evaluate('GS.energy')>energy_before
 energy_answer=page.evaluate('GS.energy')
 page.locator('.summon-btn').first.click()
 assert page.evaluate('GS.units.filter(x=>x.side==="my"&&!x.dead).length')==1
 assert page.evaluate('GS.energy')<energy_answer
 for btn in page.locator('.summon-btn,.upgrade-btn').all():
  rect=btn.bounding_box()
  assert rect['height']>=44 and rect['width']>=44
 page.locator('#summon-bar').scroll_into_view_if_needed()
 page.screenshot(path=str(artifacts/'rangers-summon-after.png'))
 print('rangers energy reward, summon cost, 44px control PASS')
 b.close()
