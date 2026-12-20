const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({...(process.env.CHROME_PATH ? {executablePath: process.env.CHROME_PATH} : {}),headless:true});
 for(const viewport of [{width:610,height:490},{width:1200,height:800}]){
   const page=await browser.newPage({viewport});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto((process.env.KART_BASE_URL || 'http://127.0.0.1:18762') + '/grammar-kart/multi.html');
   await page.evaluate(()=>{
     window.messages=[];window.addEventListener('message',e=>window.messages.push(e.data));
     window.room={mode:'grammar_kart',startedAt:Date.now(),kartLaps:1,self:{rank:2,nickname:'테스터',kart:{distance:450,speed:83,charge:1,lane:0,boostStock:0,missiles:0,shields:0},currentQuestion:{id:'q0',occurrenceIndex:0,kor:'알맞은 답을 골라 보세요.',eng:'She ___ the book every day.',type:'mcq',opts:['read','reads','reading','is read']}},leaderboard:[]};
     window.postMessage({type:'grammar-kart-init',playerId:'p',room,connected:true},location.origin);
   });
   await page.locator('.choices button').nth(1).click();
   await page.waitForTimeout(300);
   assert.equal(await page.locator('.choices button.lane-selected').textContent(),'B. reads');
   assert.equal(await page.evaluate(()=>messages.filter(x=>x.type==='grammar-kart-answer-request').length),0);
   const rect=await page.locator('#track').boundingBox();assert(rect.height>=100);
   if (process.env.KART_SCREENSHOT_DIR) await page.screenshot({path:process.env.KART_SCREENSHOT_DIR+'/multi-kart-'+viewport.width+'.png'});
   await page.evaluate(() => {
     room.self.kart.distance = 820;
     window.postMessage({type:'grammar-kart-state',room,connected:true},location.origin);
   });
   await page.waitForFunction(()=>messages.some(x=>x.type==='grammar-kart-answer-request'));
   const answers=await page.evaluate(()=>messages.filter(x=>x.type==='grammar-kart-answer-request'));
   assert.equal(answers.length,1);assert.equal(answers[0].answer,'reads');
   await page.evaluate(()=>window.postMessage({type:'grammar-kart-answer-result',result:{questionId:'q0',occurrenceIndex:0,correct:true,correctAnswer:'reads'}},location.origin));
   await page.locator('.choices button.correct').waitFor();
   await page.locator('#question').waitFor({state:'hidden',timeout:5000});
   await page.evaluate(()=>window.postMessage({type:'grammar-kart-state',room},location.origin));
   await page.waitForTimeout(100);
   assert(await page.locator('#question').isHidden());
   await page.evaluate(() => {
     room.self.kart.distance = 900;
     room.self.currentQuestion = {...room.self.currentQuestion, id:'q1', occurrenceIndex:1};
     window.postMessage({type:'grammar-kart-state',room,connected:true},location.origin);
   });
   await page.locator('.choices button').first().waitFor();
   assert.equal(await page.locator('.choices button.lane-selected').count(),0);
   await page.evaluate(() => {
     room.self.kart.distance = 1270;
     window.postMessage({type:'grammar-kart-state',room,connected:true},location.origin);
   });
   await page.waitForFunction(()=>messages.filter(x=>x.type==='grammar-kart-answer-request').length===2);
   const unanswered=await page.evaluate(()=>messages.filter(x=>x.type==='grammar-kart-answer-request')[1]);
   assert.equal(unanswered.answer,'');
   assert.equal(unanswered.timedOut,true);
   await page.evaluate(()=>window.postMessage({type:'grammar-kart-answer-result',result:{questionId:'q1',occurrenceIndex:1,correct:false,correctAnswer:'read'}},location.origin));
   await page.locator('#question').waitFor({state:'hidden'});
   await page.evaluate(() => {
     room.self.kart.distance = 1760;
     room.self.currentQuestion = {...room.self.currentQuestion, id:'q2', occurrenceIndex:2};
     window.postMessage({type:'grammar-kart-state',room,connected:false},location.origin);
   });
   await page.locator('.choices button').nth(0).click();
   assert.equal(await page.evaluate(()=>messages.filter(x=>x.type==='grammar-kart-answer-request').length),2);
   await page.evaluate(()=>window.postMessage({type:'grammar-kart-state',room,connected:true},location.origin));
   await page.locator('.choices button').nth(0).click();
   await page.waitForFunction(()=>messages.filter(x=>x.type==='grammar-kart-answer-request').length===3);
   assert.equal(await page.evaluate(()=>messages.filter(x=>x.type==='grammar-kart-answer-request')[2].answer),'read');
   assert.deepEqual(errors,[]);
   console.log(viewport,rect,'passed',answers[0]);
   await page.close();
 }
 await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
