"""Local browser smoke: four-player results, connection shutdown and audio controls."""
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
import json, os, re

origin = os.getenv('MG_ORIGIN', 'http://127.0.0.1:8787')
assert urlparse(origin).hostname in ('127.0.0.1', 'localhost', '::1'), 'Local test servers only'
artifacts = Path(os.getenv('MG_QA_ARTIFACTS', '/tmp/mg-results-qa'))
artifacts.mkdir(parents=True, exist_ok=True)
bank_path = Path(__file__).resolve().parents[1] / 'multiplayer-worker/src/generated/questions.json'
bank = json.loads(bank_path.read_text())['units']['g1-l1-be-verb']
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.getenv('MG_BROWSER', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), headless=True)
    for game in os.getenv('MG_GAMES', '스피드 점수전,우주 약탈단,문법 레이싱').split(','):
        teacher = browser.new_page(viewport={'width': 1280, 'height': 800})
        errors = []
        teacher.on('pageerror', lambda error: errors.append(str(error)))
        teacher.goto(origin + '/multiplayer/')
        teacher.get_by_role('button', name='교사 로그인 · 메뉴').click()
        teacher.get_by_role('button', name=game, exact=False).click()
        teacher.get_by_role('button', name='게임방 만들기').click()
        teacher.locator('[data-action="start-room"]').wait_for()
        code = re.search(r'\b\d{6}\b', teacher.locator('body').inner_text()).group()
        students = []
        for i in range(4):
            context = browser.new_context(viewport={'width': 390 if i == 0 else 610, 'height': 844 if i == 0 else 490}, reduced_motion='reduce' if i == 0 else 'no-preference')
            context.add_init_script('''window.__oscillators=0; const OriginalAudioContext=window.AudioContext; if(OriginalAudioContext) window.AudioContext=class extends OriginalAudioContext { createOscillator(){window.__oscillators++; return super.createOscillator();} };''')
            student = context.new_page()
            student.on('pageerror', lambda error: errors.append(str(error)))
            student.goto(origin + '/multiplayer/?join=1')
            student.locator('#room-code').fill(code)
            student.locator('#nickname').fill('시상' + str(i))
            student.locator('#join-form button[type=submit]').click()
            student.get_by_text('선생님을 기다리는 중').wait_for()
            students.append(student)
        teacher.locator('[data-action="start-room"]:not([disabled])').wait_for()
        teacher.locator('[data-action="start-room"]').click()
        teacher.locator('[data-action="finish-room"]').first.wait_for()
        if game != '문법 레이싱':
            student = students[0]
            question = student.locator('.space-question-card h2' if game == '우주 약탈단' else '.arena-projection .question-eng')
            question.wait_for()
            answer = next(item['ans'] for item in bank if item['eng'] == question.inner_text())
            options = student.locator('.space-answers .answer-button' if game == '우주 약탈단' else '.arena-answers .answer-button')
            next(button for button in options.all() if button.inner_text().split('\n')[-1].strip() == answer).click()
            if game == '우주 약탈단':
                student.locator('[data-action="space-planet"]').first.wait_for()
                student.locator('[data-action="space-planet"]').first.click()
            student.wait_for_timeout(800)
        teacher.on('dialog', lambda dialog: dialog.accept())
        teacher.locator('[data-action="finish-room"]').first.click()
        teacher.locator('[data-results-stage]').wait_for(timeout=20000)
        teacher.wait_for_timeout(1400)
        assert teacher.evaluate('scrollY') == 0, 'teacher results should open at top'
        teacher.screenshot(path=str(artifacts / f'{game}-teacher-desktop.png'))
        for i, student in enumerate(students):
            student.locator('[data-results-stage]').wait_for(timeout=20000)
            student.wait_for_timeout(1000)
            assert student.locator('.student-result-summary .student-result-record').count() == 1
            assert student.locator('.student-result-summary .student-result-stats').is_visible()
            assert student.locator('.student-result-summary .student-result-actions').is_visible()
            assert student.locator('.results-podium-person').count() == 0
            assert student.locator('.leaderboard .rank-row').count() == 4
            assert '시상0' in student.locator('.leaderboard').last.inner_text()
            assert not student.locator('.reconnect-panel').count()
            assert '연결을 다시 확인' not in student.locator('body').inner_text()
            assert student.locator('[data-results-fanfare]').is_visible()
            if i < 2:
                assert student.evaluate('scrollY') == 0, 'student results should open at top'
                student.screenshot(path=str(artifacts / f'{game}-{i}.png'))
        student = students[1]
        student.wait_for_timeout(2800)
        before = student.evaluate('window.__oscillators')
        student.locator('[data-results-fanfare]').click()
        student.wait_for_timeout(150)
        assert student.evaluate('window.__oscillators') > before, 'manual fanfare must create WebAudio voices'
        student.locator('[data-results-sound-toggle]').click()
        student.wait_for_timeout(2800)
        before = student.evaluate('window.__oscillators')
        student.locator('[data-results-fanfare]').click()
        student.wait_for_timeout(150)
        assert student.evaluate('window.__oscillators') == before, 'mute must suppress fanfare'
        assert all('연결을 다시 확인' not in s.locator('body').inner_text() for s in students)
        assert not errors, errors
        print('PASS', game, 'four rankings, result disconnect, audio replay and mute', flush=True)
        teacher.close()
        for student in students:
            student.context.close()
    browser.close()
