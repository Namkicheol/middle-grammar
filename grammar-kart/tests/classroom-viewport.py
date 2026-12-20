"""Local static-server regression for shared solo/classroom canvas and touch targets."""
from playwright.sync_api import sync_playwright
import os
from pathlib import Path

origin = os.getenv('KART_BASE_URL','http://127.0.0.1:8766')
artifacts = Path(os.getenv('MG_QA_ARTIFACTS','/tmp/mg-kart-mobile-qa'))
artifacts.mkdir(parents=True,exist_ok=True)
with sync_playwright() as p:
 for browser_name,b in [('chromium',p.chromium.launch(executable_path=os.getenv('MG_BROWSER','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'))),('webkit',p.webkit.launch())]:
  for w,h in [(400,576),(393,852),(768,1024),(1024,768),(852,393),(610,490)]:
   ctx=b.new_context(viewport={'width':w,'height':h},has_touch=True,is_mobile=True,device_scale_factor=1);page=ctx.new_page(); errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   page.goto(origin+'/grammar-kart/multi.html');page.evaluate("""()=>{window.messages=[];window.addEventListener('message',e=>messages.push(e.data));window.room={mode:'grammar_kart',startedAt:Date.now(),kartLaps:3,participantCount:2,self:{rank:2,nickname:'QA',kart:{distance:450,speed:83,charge:1,lane:0,boostStock:0,missiles:0,shields:0,heldItem:'banana',itemCooldownMs:3500},currentQuestion:{id:'q0',occurrenceIndex:0,kor:'그녀는 매일 책을 읽습니다.',eng:'She ___ the book every day.',type:'mcq',opts:['read','reads','reading','is read']}},leaderboard:[]};window.postMessage({type:'grammar-kart-init',playerId:'p',room,connected:true},location.origin);}""")
   choices=page.locator('.choices button');choices.first.wait_for();assert choices.count()==4
   for l in [*choices.all(),page.locator('#left'),page.locator('#right'),page.locator('#weapon')]:
    rect=l.bounding_box();assert rect['height']>=44 and rect['y']>=0 and rect['y']+rect['height']<=h+1 and rect['x']>=0 and rect['x']+rect['width']<=w+1,(browser_name,w,h,l.inner_text(),rect)
   # Choices are actually inside the visible question scroll container.
   q=page.locator('#question').bounding_box();last=choices.last.bounding_box();assert last['y']+last['height'] <= q['y']+q['height']+1,(browser_name,w,h,q,last)
   assert page.locator('#weapon').is_disabled();assert page.locator('#weapon').get_attribute('data-cooling') is not None
   choices.nth(1).tap();page.wait_for_timeout(600);assert page.locator('.choices .lane-selected').inner_text()=='B. reads';assert page.evaluate("messages.filter(m=>m.type==='grammar-kart-answer-request').length")==0
   page.screenshot(path=str(artifacts/f'{browser_name}-multi-after-{w}x{h}.png'))
   page.evaluate("room.self.kart.distance=820;window.postMessage({type:'grammar-kart-state',room,connected:true},location.origin)")
   page.wait_for_function("messages.some(m=>m.type==='grammar-kart-answer-request')");assert page.evaluate("messages.find(m=>m.type==='grammar-kart-answer-request').answer")=='reads'
   page.evaluate("window.postMessage({type:'grammar-kart-answer-result',result:{questionId:'q0',occurrenceIndex:0,correct:true,correctAnswer:'reads'}},location.origin)")
   page.locator('.choices button.correct').wait_for();assert page.locator('.choices button.correct').inner_text()=='B. reads'
   page.evaluate("room.self.kart.distance=1850;room.self.kart.itemCooldownMs=0;room.self.currentQuestion=null;window.postMessage({type:'grammar-kart-state',room,connected:true},location.origin)")
   page.wait_for_function("document.getElementById('lap').textContent==='LAP 2 / 3' && !document.getElementById('weapon').disabled")
   page.locator('#weapon').tap()
   page.wait_for_function("messages.filter(m=>m.type==='grammar-kart-weapon-request'&&m.weapon==='banana').length===1")
   assert page.locator('#weapon').is_disabled()
   if w in (400,852):
    long_question={'id':'long','occurrenceIndex':3,'kor':'좋은 코치는 선수들을 자신감 있게 만들고, 나는 그들이 이길 거라고 생각한다.','eng':'다음 중 어법에 맞는 것을 고르세요.','type':'mcq','opts':['The good coach makes the players confidently, and I think that they will win.','The good coach makes the players confident, and I think that they will win.','The good coach makes the players confident, and I think which they will win.','The good coach makes the players confidence, and I think that they will win.']}
    page.evaluate('question=>{room.self.kart.distance=2250;room.self.currentQuestion=question;window.postMessage({type:"grammar-kart-state",room,connected:true},location.origin)}',long_question)
    page.get_by_text(long_question['eng'],exact=True).wait_for()
    panel=page.locator('#question').bounding_box();last=page.locator('.choices button').last.bounding_box()
    assert last['y']+last['height']<=panel['y']+panel['height']+1,(browser_name,w,h,panel,last)
    page.screenshot(path=str(artifacts/f'{browser_name}-multi-long-{w}x{h}.png'))
   assert not errors,errors
   print('PASS',browser_name,w,h,q,flush=True);ctx.close()
  b.close()
