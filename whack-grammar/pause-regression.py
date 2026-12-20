"""Run with a local server: python3 whack-grammar/pause-regression.py [port]."""
import sys
from playwright.sync_api import sync_playwright

port = int(sys.argv[1]) if len(sys.argv) > 1 else 8767
with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
    page = browser.new_page()
    page.goto(f'http://127.0.0.1:{port}/whack-grammar/?unit=all&debug', wait_until='domcontentloaded')
    page.locator('#btn-go').click()
    page.wait_for_timeout(700)
    page.evaluate('window.dispatchEvent(new Event("blur"))')
    before = page.evaluate('({hp:__whack.hp, idx:__whack.qIdx, bar:document.querySelector("#q-bar").style.transform})')
    page.wait_for_timeout(10500)
    after = page.evaluate('({hp:__whack.hp, idx:__whack.qIdx, bar:document.querySelector("#q-bar").style.transform})')
    assert before == after, (before, after)
    assert page.locator('#whack-pause').is_visible()
    page.locator('#whack-pause button').click()
    assert not page.locator('#whack-pause').is_visible()
    page.wait_for_timeout(300)
    assert page.evaluate('__whack.hp') == before['hp']
    print('PASS: pause preserves HP, question and timer; explicit resume works')
    browser.close()
