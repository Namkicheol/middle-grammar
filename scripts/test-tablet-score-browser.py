"""Local two-engine classroom score race, tablet layouts, reconnect and compact results."""
import json
import os
import re
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

origin = os.getenv("MG_ORIGIN", "http://127.0.0.1:8787")
assert urlparse(origin).hostname in ("localhost", "127.0.0.1", "::1")
artifacts = Path(os.getenv("MG_QA_ARTIFACTS", "/tmp/mg-tablet-qa"))
artifacts.mkdir(parents=True, exist_ok=True)
bank = json.loads((Path(__file__).resolve().parents[1] / "multiplayer-worker/src/generated/questions.json").read_text())["units"]["g1-l1-be-verb"]
sizes = [(400, 576), (393, 852), (768, 1024), (1024, 768), (1024, 640), (852, 393)]


def visible_in_viewport(page, loc, width, height):
    rect = loc.bounding_box()
    return rect and rect["x"] >= -1 and rect["y"] >= -1 and rect["x"] + rect["width"] <= width + 1 and rect["y"] + rect["height"] <= height + 1


def verify_layout(page, width, height):
    page.set_viewport_size({"width": width, "height": height})
    page.evaluate("window.scrollTo(0, 0)")
    page.wait_for_timeout(120)
    options = page.locator(".arena-answers .answer-button")
    assert options.count() == 4, options.count()
    for option in options.all():
        assert visible_in_viewport(page, option, width, height), (width, height, option.bounding_box())
        assert option.bounding_box()["height"] >= 44
    assert visible_in_viewport(page, page.locator(".arena-scoreboard"), width, height)
    assert not page.evaluate("document.documentElement.scrollWidth > innerWidth")


def respond(page, choose_correct):
    question = page.locator(".arena-projection .question-eng").inner_text()
    answer = next(item["ans"] for item in bank if item["eng"] == question)
    options = page.locator(".arena-answers .answer-button").all()
    match = next(option for option in options if option.get_attribute("data-answer") == answer)
    target = match if choose_correct else next(option for option in options if option.get_attribute("data-answer") != answer)
    target.tap()
    page.wait_for_function("q => document.querySelector('.question-eng')?.textContent !== q", arg=question)
    page.locator(".arena-answer-status .feedback").wait_for()
    return answer


with sync_playwright() as p:
    chrome = p.chromium.launch(executable_path=os.getenv("MG_CHROME", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"), headless=True)
    webkit = p.webkit.launch(headless=True)
    teacher = chrome.new_page(viewport={"width": 1280, "height": 800})
    pages = [teacher]
    errors = []
    teacher.on("pageerror", lambda e: errors.append(str(e)))
    teacher.goto(origin + "/multiplayer/")
    teacher.get_by_role("button", name="교사 로그인 · 메뉴").click()
    teacher.get_by_role("button", name=re.compile("스피드 점수전")).click()
    teacher.locator(".setup-more summary").click()
    teacher.locator(".toggle-row").filter(has_text="문제 순서 섞기").click()
    teacher.get_by_role("button", name="게임방 만들기").click()
    teacher.locator('[data-action="start-room"]').wait_for()
    code = re.search(r"\b\d{6}\b", teacher.locator("body").inner_text()).group()
    for browser, name in [(chrome, "QA Chrome"), (webkit, "QA WebKit")]:
        page = browser.new_page(viewport={"width": 400, "height": 576}, has_touch=True, is_mobile=True, device_scale_factor=1)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{origin}/multiplayer/?join=1&room={code}")
        page.locator("#nickname").fill(name)
        page.locator("#join-form button[type=submit]").click()
        page.get_by_text("선생님을 기다리는 중").wait_for(timeout=15000)
        pages.append(page)
    teacher.locator('[data-action="start-room"]:not([disabled])').click()
    for index, page in enumerate(pages[1:]):
        page.locator(".arena-answers .answer-button").first.wait_for()
        for width, height in sizes:
            verify_layout(page, width, height)
            if index == 1 or (width, height) in [(400, 576), (1024, 640)]:
                page.screenshot(path=str(artifacts / f"score-{'webkit' if index else 'chrome'}-{width}x{height}.png"))
        page.set_viewport_size({"width": 400, "height": 576})
    a, b = pages[1:]
    respond(a, True)
    respond(a, True)
    verify_layout(b, 1024, 768)
    respond(b, True)
    verify_layout(b, 768, 1024)
    correct_answer = respond(b, False)
    a.locator(".arena-score-item").filter(has_text="210점").wait_for()
    b.locator(".arena-score-item").filter(has_text="100점").wait_for()
    teacher.get_by_text("210점", exact=True).wait_for()
    teacher.get_by_text("100점", exact=True).wait_for()
    b.reload()
    b.locator(".arena-answers .answer-button").first.wait_for()
    b.locator(".arena-score-item").filter(has_text="100점").wait_for()
    verify_layout(b, 400, 576)
    teacher.on("dialog", lambda dialog: dialog.accept())
    teacher.locator('[data-action="finish-room"]').first.click()
    teacher.locator("[data-results-stage]").wait_for()
    assert "210점" in teacher.locator("[data-results-stage]").inner_text()
    assert "100점" in teacher.locator("[data-results-stage]").inner_text()
    for page, score, answered, expected in [(a, "210점", "2 / 2", "100%"), (b, "100점", "1 / 2", "50%")]:
        page.locator(".student-result-summary").wait_for()
        page.locator(".student-result-record").get_by_text(score, exact=True).wait_for()
        assert expected in page.locator(".student-result-stats").inner_text()
        assert answered.replace(" ", "") in page.locator(".student-result-stats").inner_text().replace(" ", "")
        assert page.locator(".student-result-ranking .rank-row").count() == 2
        assert page.locator(".student-last-answer").is_visible()
        assert visible_in_viewport(page, page.locator(".student-result-actions"), 400, 576)
        assert not page.evaluate("document.documentElement.scrollWidth > innerWidth")
        page.screenshot(path=str(artifacts / f"result-{'chrome' if page is a else 'webkit'}-400x576.png"))
        for width, height in [(393, 852), (768, 1024), (1024, 768), (852, 393)]:
            page.set_viewport_size({"width": width, "height": height})
            page.evaluate("window.scrollTo(0, 0)")
            assert visible_in_viewport(page, page.locator(".student-result-actions"), width, height)
            assert not page.evaluate("document.documentElement.scrollWidth > innerWidth")
            if page is b:
                page.screenshot(path=str(artifacts / f"result-webkit-{width}x{height}.png"))
    assert correct_answer in b.locator(".student-last-answer").inner_text()
    assert "오답" in b.locator(".student-last-answer").inner_text()
    assert not errors, errors
    print("PASS Chrome + WebKit touch: six viewports, correct/wrong, live scores, refresh, full final rank and feedback")
    chrome.close()
    webkit.close()
