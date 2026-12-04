---
name: middle-grammar-sounds
description: middle-grammar 효과음 시스템(sounds.js). Web Audio API 기반 정답/오답/결과 사운드. 새 워크시트에 sounds.js 연결하는 방법. sounds.js 수정·연결 작업 시 호출.
---

# 효과음 시스템 (sounds.js)

Web Audio API 기반. 외부 오디오 파일 없이 브라우저에서 직접 생성.

## 사운드 종류

| 상황 | 내용 |
|------|------|
| 정답 | E5→G5 밝은 두 음 (sine) |
| 오답 | D4→B3 부드러운 낮은 두 음 (triangle, 기분 안 나쁘게) |
| 섹션/결과 70점↑ | C5-E5-G5-C6 4음 팡파르 |
| 섹션/결과 50~69점 | C5-E5-G5 3음 |
| 섹션/결과 50점 미만 | C5-D5 2음 (격려) |

- 빈칸 미입력(`답을 입력하세요!`) 등 유효성 오류는 오답 소리 없음
- 섹션 팝업 + 결과화면 동시 발생 시 1.5초 쿨다운으로 중복 재생 방지

## 연결 방식

`sounds.js`는 `window.toast` / `window.egmToast` / `window.showScorePopup`을 래핑하고, `MutationObserver`로 `#result` / `#egm-result` div를 감지한다. **각 워크시트 HTML은 별도 수정 불필요** — `score-popup.js` 다음에 스크립트 한 줄만 추가.

```html
<script src="../score-popup.js"></script>
<script src="../sounds.js"></script>
```

- `gerund-basic/index.html`은 `egmToast`(type: `'o'`/`'x'`) 사용 → 자동 감지
- 나머지 파일은 `toast`(type: `'ok'`/`'ng'`) 사용 → 자동 감지

## 새 워크시트에 효과음 추가 시

`score-popup.js` 뒤에 `<script src="../sounds.js"></script>` 한 줄 추가. `toast` 함수가 표준 패턴(`type: 'ok'`/`'ng'`)을 따르면 자동으로 작동.

## 새 게임 효과음 제작

- 정답·오답·힌트·완료음처럼 짧은 소리가 더 필요하면 [Lumina SFX](https://github.com/LuminaBench/lumina-sfx)를 선택 도구로 사용한다. 출처의 릴리스나 커밋을 고정하고, 제작 환경에서 WAV로 렌더링한다.
- `menu-confirm-pluck`은 정답, `menu-focus-tap`은 힌트 시안으로 사용할 수 있다. 오답은 짧고 부드럽게 조정한다. `console-error-buzz`를 쓸 때는 음량을 낮춰 정답음보다 튀지 않는지 확인한다.
- 배경음악을 켠 상태에서 실제 게임으로 들어 본다. 빈 답 제출이나 새로고침에는 답안 효과음을 내지 않고, 같은 이벤트가 두 번 울리지 않는지 확인한다.
- [렌더된 효과음의 이용 조건](https://github.com/LuminaBench/lumina-sfx/blob/81939e56b880532b2cb094954a50c5aa7a2ea302/LICENSE)을 확인한 뒤, 게임에는 실제 사용하는 효과음 파일만 넣는다. 제작 기록에 원본 커밋과 사용한 레시피를 남긴다.
