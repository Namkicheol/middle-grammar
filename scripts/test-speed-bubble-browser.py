"""Run against a local static server on 127.0.0.1:8767."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import os
import re

artifacts = Path(os.getenv("MG_QA_ARTIFACTS", "/tmp/mg-gp-qa-1219"))
artifacts.mkdir(parents=True, exist_ok=True)
base = "http://127.0.0.1:8767"
with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path=os.getenv("MG_BROWSER", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"))
    page = browser.new_page(viewport={"width":610, "height":490})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(base+"/game/", wait_until="domcontentloaded")
    page.locator('[data-mode="speed"]').click()
    page.locator('.unit-card').filter(has=page.locator('[data-best-for="g1-l1-be-verb"]')).click()
    page.locator("#speed-ready-button").wait_for()
    page.wait_for_timeout(1100)
    assert page.locator("#speed-time").inner_text() == "5:00"
    assert page.evaluate("speedStartTs") == 0
    # Fixed sample choices; no question bank contents are modified.
    page.evaluate("""() => {
      speedPool=[
        {eng:'We ___ friends.',kor:'우리는 친구들이다.',ans:'are',opts:['are','is','am','be']},
        {eng:'They ___ teachers.',kor:'그들은 선생님이 아니다.',ans:'are not',opts:['is not','are not','am not','not are']},
        {eng:'He ___ tired.',kor:'그는 피곤하지 않다.',ans:'is not',opts:['is not','are not','am not','not is']}
      ];
    }""")
    page.locator("#speed-ready-button").click()
    page.locator("#speed-options .speed-opt").first.wait_for()
    def contrast(locator):
        return locator.evaluate("""el=>{
          const css=getComputedStyle(el);
          const luminance=rgb=>rgb.match(/\\d+/g).slice(0,3).map(Number).map(c=>{c/=255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4}).reduce((a,c,i)=>a+c*[.2126,.7152,.0722][i],0);
          const a=luminance(css.color),b=luminance(css.backgroundColor);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)
        }""")
    for option in page.locator("#speed-options .speed-opt").all():
        option.hover()
        assert contrast(option)>=4.5
        option.focus()
        assert contrast(option)>=4.5
    page.screenshot(path=str(artifacts/"speed-610-after.png"))
    page.locator("#speed-options .speed-opt").filter(has_text=re.compile("^are$")).click()
    page.wait_for_timeout(800)
    assert page.evaluate("speedScore") == 100
    page.locator("#speed-options .speed-opt").filter(has_text=re.compile("^is not$")).click()
    page.locator("#speed-review-next").wait_for()
    freeze = page.locator("#speed-time").inner_text()
    page.wait_for_timeout(3300)
    assert page.locator("#speed-time").inner_text()==freeze and page.evaluate("speedScore")==80
    assert "are not" in page.locator("#speed-review").inner_text()
    for option in page.locator("#speed-options .speed-opt").all():
        assert option.is_disabled() and contrast(option)>=4.5
    page.screenshot(path=str(artifacts/"speed-review-after.png"))
    page.locator("#speed-review-next").click()
    page.locator("#speed-options .speed-opt").filter(has_text=re.compile("^is not$")).click()
    assert page.evaluate("speedScore")==180
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    page.locator("#speed-ready-button").wait_for()
    assert page.locator("#speed-ready-button").inner_text()=="계속하기"
    clock=page.locator("#speed-time").inner_text()
    page.wait_for_timeout(1200)
    assert page.locator("#speed-time").inner_text()==clock
    page.locator("#speed-ready-button").click()
    print("PASS: speed 610px, every choice hover/focus/disabled contrast, +100/-20/+100, review clock hold and resume")
    page.goto(base+"/game/",wait_until="domcontentloaded")
    page.locator('[data-mode="bubble"]').click()
    page.locator('[data-min="1"]').click()
    page.locator('.unit-card').filter(has=page.locator('[data-best-for="g1-l1-be-verb"]')).click()
    page.locator("#bubble-ready-button").wait_for()
    page.wait_for_timeout(1500)
    assert page.locator("#hud-time").inner_text()=="1:00"
    assert page.evaluate("gameStartTs===0 && !canShoot")
    page.screenshot(path=str(artifacts/"bubble-610-ready-after.png"))
    page.locator("#bubble-ready-button").click()
    page.wait_for_timeout(1400)
    assert page.evaluate("gameStartTs>0 && canShoot")
    assert page.locator("#hud-time").inner_text()!="1:00"
    assert not errors,errors
    page.screenshot(path=str(artifacts/"bubble-610-playing-after.png"))
    print("PASS: bubble 1-minute explicit start and timer, no page errors")
    browser.close()
