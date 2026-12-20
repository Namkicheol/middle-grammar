"""Two real browser engines: preload barrier, question exposure timing and result."""
import asyncio
import os
import re
import time
from pathlib import Path
from urllib.parse import urlparse
from playwright.async_api import async_playwright

ORIGIN = os.environ.get("MG_QA_ORIGIN", "http://127.0.0.1:8787")
assert urlparse(ORIGIN).hostname in ("127.0.0.1", "localhost", "::1")
ARTIFACTS = Path(os.environ.get("MG_QA_ARTIFACTS", "/tmp/mg-classroom-readiness"))
ARTIFACTS.mkdir(parents=True, exist_ok=True)

async def main():
    async with async_playwright() as p:
        api = await p.request.new_context(base_url=ORIGIN, extra_http_headers={"X-Dev-Teacher-Email": "teacher@local.test"})
        response = await api.post("/api/teacher/rooms", data={
            "mode": "bubble_battle", "durationSeconds": 180, "questionCount": 5,
            "setTitle": "QA 준비", "customQuestions": [
                {"prompt": f"Choose answer {i}.", "answer": f"answer-{i}", "choices":[f"answer-{i}", f"wrong-{i}", f"other-{i}", f"fourth-{i}"]}
                for i in range(1, 6)
            ], "playStyle": "individual", "allowLateJoin": True, "shuffleQuestions": False,
        })
        assert response.ok, await response.text()
        code = (await response.json())["code"]
        chromium = await p.chromium.launch(headless=True)
        webkit = await p.webkit.launch(headless=True)
        a = await chromium.new_page(viewport={"width": 768, "height": 1024}, has_touch=True)
        b = await webkit.new_page(viewport={"width": 393, "height": 852}, has_touch=True)
        errors = []
        delay = asyncio.Event()
        requested = asyncio.Event()
        async def hold(route):
            requested.set()
            await delay.wait()
            await route.continue_()
        await b.route(re.compile(r"127\.0\.0\.1:8791/game/\?.*classroom=1"), hold)

        async def teacher():
            response = await api.get(f"/api/teacher/rooms/{code}/state")
            assert response.ok, await response.text()
            data = await response.json()
            return data.get("room", data)

        async def join(page, name):
            page.on("pageerror", lambda error: errors.append(f"{name}: {error}"))
            await page.goto(ORIGIN+"/multiplayer/?join=1", wait_until="domcontentloaded")
            await page.locator("#room-code").fill(code)
            await page.locator("#nickname").fill(name)
            await page.get_by_role("button", name="게임방 참가하기").click()
            await page.get_by_text("선생님을 기다리는 중", exact=True).wait_for(timeout=15000)

        try:
            await asyncio.gather(join(a, "QA-Chromium"), join(b, "QA-WebKit"))
            await asyncio.wait_for(requested.wait(), 15)
            await a.get_by_text("게임 준비 완료", exact=False).wait_for(timeout=20000)
            await b.get_by_text("게임 준비 중", exact=False).wait_for(timeout=5000)
            resp = await api.post(f"/api/teacher/rooms/{code}/start")
            assert resp.ok, await resp.text()
            state = await teacher()
            assert state["startedAt"] > time.time()*1000 + 10_000, state
            proposed = state["startedAt"]
            await asyncio.sleep(3)
            assert (await teacher())["startedAt"] == proposed
            assert await a.locator("[data-classroom-time]").inner_text() == "3:00"
            assert await b.locator("[data-classroom-time]").inner_text() == "3:00"
            await b.screenshot(path=str(ARTIFACTS/"bubble-delayed-webkit.png"))
            print("PASS deliberately blocked WebKit iframe: both clocks remained 3:00 during common preparation", flush=True)
            delay.set()
            await asyncio.gather(a.locator(".classroom-connection").wait_for(state="hidden", timeout=22000),
                                 b.locator(".classroom-connection").wait_for(state="hidden", timeout=22000))
            state = await teacher()
            assert state["startedAt"] < proposed, state
            assert state["startedAt"] <= time.time()*1000
            print("PASS common start released early after both children ready", flush=True)

            async def answer(page, index, word):
                f = page.frame_locator("iframe.classroom-frame")
                child = page.frame(url=lambda url: "mode=bubble" in url)
                canvas = f.locator("#gameCanvas")
                await canvas.wait_for()
                choices = f.locator("#quiz-opts .quiz-opt")
                shots = 0
                deadline = time.monotonic()+40
                while not await choices.first.is_visible():
                    assert time.monotonic()<deadline, "grammar chance absent"
                    current = await child.evaluate("({canShoot,gameOver})")
                    if current["canShoot"] and not current["gameOver"]:
                        rect = await canvas.bounding_box()
                        await canvas.tap(position={"x": rect["width"]*(.2+.2*(shots%4)), "y": rect["height"]*.2})
                        shots += 1
                    await asyncio.sleep(.15)
                before = time.monotonic()
                await page.screenshot(path=str(ARTIFACTS/f"bubble-quiz-{index}.png"))
                await choices.filter(has_text=word).tap()
                print(f"PASS {index}: quiz after {shots} real canvas taps; tap within {(time.monotonic()-before):.2f}s", flush=True)

            await asyncio.gather(answer(a, "chromium", "answer-1"), answer(b, "webkit", "wrong-1"))
            for _ in range(60):
                scores = (await teacher())["leaderboard"]
                if all(row["answeredCount"] == 1 for row in scores):
                    break
                await asyncio.sleep(.1)
            assert [row["score"] for row in scores] == [100,0], scores
            assert all(0 <= row["averageResponseTimeMs"] < 5000 for row in scores), scores
            print("PASS scores and exposure response times", [(x["score"], x["averageResponseTimeMs"]) for x in scores], flush=True)
            assert (time.time()*1000 - state["startedAt"]) > 5000, "quiz must occur well after launch"
            await b.reload(wait_until="domcontentloaded")
            await b.locator(".classroom-connection").wait_for(state="hidden", timeout=20000)
            assert (await b.locator("[data-classroom-score]").inner_text()) == "0점"
            assert sum(row["answeredCount"] for row in (await teacher())["leaderboard"]) == 2
            print("PASS WebKit refresh resume retains official answers and scores", flush=True)
            resp = await api.post(f"/api/teacher/rooms/{code}/finish")
            assert resp.ok, await resp.text()
            await asyncio.gather(a.locator(".student-result-summary").wait_for(timeout=15000),
                                 b.locator(".student-result-summary").wait_for(timeout=15000))
            assert not errors, errors
            print("PASS both students receive final result", flush=True)
        finally:
            delay.set()
            await chromium.close()
            await webkit.close()
            await api.dispose()

if __name__ == "__main__":
    asyncio.run(main())
