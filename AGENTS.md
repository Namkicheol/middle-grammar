# middle-grammar

이 파일이 canonical 작업 지침이다. `CLAUDE.md`(Claude Code)와 `AGENTS.md`(Codex)는 같은 파일이다(symlink). Claude Code·Codex 공통.

## 모델 역할과 검수 범위 (2026-11-18)

사용자 첨부 `image(20261027-023447).png`의 「추천하는 4단계 AI 작업 구조」를 이 프로젝트의 작업 배분 기준으로 적용한다.

| 모델 | 이미지의 역할 | 담당 범위 | 권장 업무 건수 비율 |
| --- | --- | --- | --- |
| Astra 6.3 | 총괄 책임자 | 전체 계획·작업 배분·아키텍처·최종 검수 | 5% |
| Sol 6.2 | 수석 개발자 | 복잡한 로직·DB·버그 | 20% |
| Terra 6.1 | 주력 개발자 | UI·페이지·일반 코딩 | 55% |
| Luna | 반복 작업 담당 | 분류·형식 변환·단순 생성 | 20% |

- 주 모델이 Astra 6.3이든 Sol 6.2든 전체 계획·배분과 최종 검수를 맡는다. 간단한 일은 직접 처리한다. 나눌 필요가 있는 부분만 그 난도에 충분한 하위 모델에 맡겨 토큰을 절약한다. 담당 모델이 변경·검증 결과를 요약해 보고하면 주 모델이 이를 통합한다. 표의 비율은 업무 건수 기준 참고값이다.
- 작업을 시작할 때 현재 도구의 선택 가능한 모델 목록을 확인한다. 사용자가 버전을 지정하면 그 지시를 우선한다. Astra는 `gpt-6.3-astra`를 기준으로 하며 Astra·Sol·Terra 각 계열의 최신 정식 버전을 사용한다. 주 모델이 판단을 마친 항목은 별도 Astra 검수를 생략한다.
- Terra는 개별 문서 수정·UI 개선·링크 점검 등 일반 작업과 해당 변경의 상세 코드 검수·자동 테스트를 맡는다. Sol은 여러 파일에 걸친 복잡한 개발·DB·버그와 그 범위의 상세 검수·테스트를 맡는다. Luna는 반복 작업의 결과를 먼저 자체 확인하고 필요한 자동 테스트를 실행한다.
- 기존 프로젝트의 영역별 검증 역할·독립 검증·품질 게이트는 유지하며, 해당 검증은 작업에 맞는 실행 모델에 배정한다. 검증 보고에는 변경 범위, 실행 명령과 결과, 남은 실패·중대 위험 및 판단이 필요한 사항을 간결하게 담는다.
- 주 모델의 최종 검수는 보고된 근거에 대한 핵심 판단, 중대 위험 확인, 최종 요약으로 제한한다. 사소한 변경마다 코드를 줄 단위로 다시 읽거나, 이미 통과한 상세 점검·테스트를 반복하거나, 전체 감사를 재수행하지 않는다.
- 테스트 실패, 중요한 로직 변경, 실행 모델이 판단하기 어려운 사안만 주 모델에 올린다. 추가 상세 검증이 필요하면 해당 실행 모델에 구체적인 범위를 지정하고 결과를 받는다. 새 실패나 변경된 근거 없이 반복 점검 루프를 만들지 않는다.
- 모델을 선택·위임할 수 없는 환경에서는 실제 실행 모델과 제약을 보고한다. 다른 모델이 수행한 것처럼 기록하거나 역할만으로 검증 통과를 선언하지 않는다.

## 프로젝트

- 중학 영어 문법 워크시트
- GitHub Pages 배포
- 순수 HTML/CSS/JS
- NE능률 교과서·부속 교재 자료를 참고하되 원문 복사는 금지

## 작업 흐름

1. 요청 범위를 먼저 좁힌다.
   - 사용자가 요청한 파일과 직접 관련된 공통 파일만 수정한다.
   - 관련 없는 리팩토링, 디자인 전면 개편, 새 의존성 추가는 하지 않는다.
2. 필요한 로컬 문서를 읽는다.
   - 새 워크시트: `worksheet-sentence-guide.md`, `.claude/skills/middle-grammar-worksheet/SKILL.md`
   - 정답·해설: `answer-checker-guide.md`, `.claude/skills/middle-grammar-answer/SKILL.md`
   - 디자인: `.claude/skills/middle-grammar-design/SKILL.md`
   - 효과음: `.claude/skills/middle-grammar-sounds/SKILL.md`
   - 블로그: `.claude/skills/middle-grammar-blog/SKILL.md`
   - 블로그 이미지: `.claude/skills/blog-image-pencil/SKILL.md`
   - 교사 관점 점검(워크시트): `.claude/agents/teacher-review.md` 체크리스트
   - 학생 관점 점검(게임): `.claude/agents/student-review.md` 체크리스트
3. 구현 후 변경 범위에 맞게 검증한다.
   - HTML 워크시트는 브라우저 콘솔 오류, 정답 처리, 빈 입력 방지, `sounds.js`/`score-popup.js` 로드 순서를 확인한다.
   - 게임(`game2/`, `game/`, `whack-grammar/` 등)을 만들거나 크게 고친 뒤, 또는 "게임 점검" 요청 시에는 기술 검증과 함께 `student-review` 에이전트로 학생 플레이테스트를 함께 돌린다(재미·동기·체감 난이도·선택의 의미·온보딩).
   - 문서만 바꾼 경우에는 링크·경로·우선순위 문구가 모순되지 않는지 확인한다.
4. Git 작업은 사용자의 현재 지시에 따른다.
   - 사용자가 pull/push/commit까지 맡기면 알아서 처리한다.
   - 그 외에는 변경 사항과 검증 결과를 보고한다.
   - 기존 변경은 사용자 작업으로 보고 되돌리지 않는다.

## 스킬·에이전트 자료 취급

`.claude/skills/*/SKILL.md`와 `.claude/agents/*.md`는 Claude Code의 skill/agent 정의다. Codex에서는 `.agents/skills`(현재 `.claude/skills`로 연결)와 `.codex/agents/*.toml`을 사용한다. 한쪽만 고치지 말고 공통 지침은 중립 표현으로 유지한다.

전역 지침은 `~/.claude/CLAUDE.md`(Claude Code) / `~/.codex/AGENTS.md`(Codex)에 있다.

브랜치 prefix는 사용하는 도구 관례를 따른다 (Claude Code `claude/`, Codex `codex/`).

커밋 트레일러(`Co-Authored-By: Claude…`)는 도구 기본 동작을 따르되 강제하지 않는다. Codex 커밋에는 넣지 않는다.

## 파일 구조

| 경로 | 내용 |
|------|------|
| `index.html` | 메인 허브 |
| `sounds.js` | 효과음 (Web Audio API) |
| `score-popup.js` | 점수 결과 팝업 |
| `worksheet-sentence-guide.md` | 예문 출처·문장 변형 규칙 |
| `answer-checker-guide.md` | 정답 처리·검증 규칙 |
| `refs/NE-md변환/` | NE능률 중1·중2 교과서·기본AB·심화·어법드릴 md (저작권 — `refs/`는 gitignore, 로컬 참고 전용) |
| `refs/NE-중1-교과서/` | NE능률 중1 원본 PDF·hwp + 문법연습문제·어법드릴 (로컬 전용) |
| `refs/NE-중2-교과서/` | NE능률 중2 원본 PDF + 문법연습문제 (로컬 전용) |
| `refs/학습지 참고자료/` | 미래엔(최) 본문 활동지·직소 자료 (로컬 전용) |
| `game/questions.js` | 게임·whack·game2 공유 문항 은행 (손수 관리 파일 — 재생성 금지, 직접 수정) |
| `blog-deploy/` | 티스토리 발행용 markdown |
| `blog-images/YYYY-MM-DD/` | 블로그 본문·썸네일 이미지 |
| `<topic>-basic/index.html` | 중1 기초 워크시트 |
| `<topic>-hard/index.html` | 중1 심화 워크시트 |
| `g2-<topic>-basic/index.html` | 중2 기초 워크시트 |
| `g2-<topic>-hard/index.html` | 중2 심화 워크시트 |

## 현재 워크시트 맵

| 구분 | 파일 |
|------|------|
| 중1 L1 | `be-verb/v2.html`, `general-verb-hard/index.html` |
| 중1 L2 | `gerund-basic/index.html`, `gerund-basic/index2.html`, `gerund-hard/index.html` |
| 중1 L3 | `past-be/index.html`, `past-be-hard/index.html` |
| 중1 L4 | `to-will-basic/index.html`, `to-will-hard/index.html` |
| 중1 L5 | `reflexive-to-basic/index.html`, `reflexive-to-hard/index.html` |
| 중1 L6 | `look-because-basic/index.html`, `look-because-hard/index.html` |
| 중1 L7 | `make-that-basic/index.html`, `make-that-hard/index.html` (make+형용사 & 접속사 that) |
| 중1 L8 | `exclaim-something-basic/index.html`, `exclaim-something-hard/index.html` (감탄문 What/How & -thing+형용사) |
| 중2 L1 | `g2-give-relclause-basic/index.html`, `g2-give-relclause-hard/index.html` |
| 중2 L2 | `g2-perfect-compare-basic/index.html`, `g2-perfect-compare-hard/index.html` |
| 중2 L3 | `g2-to-if-basic/index.html`, `g2-to-if-hard/index.html` |
| 중2 L4 | `g2-sothat-passive-basic/index.html`, `g2-sothat-passive-hard/index.html`, `g2-passive-practice/index.html` |
| 중2 L5 | `g2-want-relclause-basic/index.html`, `g2-want-relclause-hard/index.html` (동사+목적어+to부정사 & 목적격 관계대명사) |
| 중2 L6 | `g2-perceive-indirectq-basic/index.html`, `g2-perceive-indirectq-hard/index.html` (지각동사 & 간접의문문) |
| 중2 L7 | `g2-causative-asas-basic/index.html`, `g2-causative-asas-hard/index.html` (사역동사 & 원급 비교) |
| 중2 L8 | `g2-itto-whatto-basic/index.html`, `g2-itto-whatto-hard/index.html` (가주어 it & 의문사+to부정사) |
| 특수 | `reading-jigsaw/index.html` (리딩 직소 활동) |

## NE교과서 자료

> 모든 NE 자료는 `refs/`(gitignore, 로컬 전용) 하위에 있다. 커밋·푸시되지 않는다.

중1 자료:

```text
refs/NE-md변환/2022me_중1_L{1~8}_교과서.md
refs/NE-md변환/2022me_중1_L{1~8}_문법연습문제_기본AB.md
refs/NE-md변환/2022me_중1_L{1~8}_문법연습문제_심화.md
refs/NE-md변환/2022me_중1_L{1~8}_어법드릴문제.md
```

중2 자료:

```text
refs/NE-md변환/(22개정) 중학교 영어 2 교과서 전단원 PDF.md
refs/NE-md변환/2022me_중2_L{1~8}_문법연습문제_기본AB.md
refs/NE-md변환/2022me_중2_L{1~8}_문법연습문제_심화.md
```

중2 통합 파일 줄 범위:

| Lesson | 시작 줄 | 끝 줄 |
|--------|--------|-------|
| L1 | 1 | 1663 |
| L2 | 1664 | 2913 |
| L3 | 2914 | 4058 |
| L4 | 4059 | 5252 |
| L5 | 5253 | 6432 |
| L6 | 6433 | 8064 |
| L7~L8 | 8065 | 9092 |

## 문장·저작권 규칙

- NE능률 교과서·교재 문장을 그대로 사용하지 않는다.
- 이름·대명사만 바꾸는 것은 불충분하다.
- 주어, 목적어, 장소, 시간, 소재 등 최소 2개 이상을 바꾼다.
- 교과서 참고 예문과 창작 예문을 대략 50:50으로 섞는다.
- 원문 대조가 필요한 경우 rg/Grep으로 핵심 구절을 검색한다.

## 한국어 용어 규칙

도출과정·정답 해설·개념 설명 등 한국어 텍스트는 이 레포의 문서, 제공된 교재, 기출 원문에 있는 표현만 사용한다.

- refs에 없는 한국어 번역어를 새로 만들지 않는다.
- refs에서 한국어 표현을 찾지 못하면 영어 원어를 그대로 쓴다.
- 같은 파일 안에서 같은 개념의 한국어/영어 표현을 혼용하지 않는다.

## 새 워크시트 체크리스트

- [ ] 관련 NE 자료와 `worksheet-sentence-guide.md`를 읽었다.
- [ ] 예문은 교과서 참고 변형 50% + 창작 50%로 구성했다.
- [ ] 문제 유형은 `mcq`, `input`, `scramble`, `dist` 등을 자연스럽게 분산했다.
- [ ] 기초는 35~50문제, 심화는 종합훈련 15 + 짧은 지문 10 구조를 우선했다.
- [ ] `norm()` 적용, 빈 입력 방지, `q-kor`, `answer-hint` 규칙을 확인했다.
- [ ] scramble 단어 칩 순서는 정답 순서와 다르게 배치했다.
- [ ] `sounds.js`, `score-popup.js` 로드 순서를 확인했다.
- [ ] `index.html` 허브 카드 추가 여부를 확인했다.
- [ ] 한국어 텍스트에 임의 조어가 없는지 확인했다.
- [ ] 패턴 독점, drill 비율, 스캐폴딩, 오답 선택지, 난이도 progression을 점검했다.

## 하지 말 것

- 요청 외 디자인 전면 개편.
- `index.html` 메인 허브 레이아웃 변경 (카드 추가·순서 조정 외).
- 새 디자인 시스템·컴포넌트 라이브러리·외부 JS 의존성 추가.
- NE교과서 원문 복사·인용.
- refs에 없는 한국어 개념 번역어 도입.

## Obsidian 운영 노트 연계 (2026-09-04)

- 보관함: `/Users/namgicheol/Documents/Obsidian/내 노트`. 공통 안내는 보관함의 `90 운영/자료 관리 원칙.md`, 이 레포의 운영 요약은 `10 교육/교육 프로젝트 목록.md` 안 `middle-grammar` 프로젝트 구역을 사용한다.
- 원본 콘텐츠·코드, 이 레포의 `AGENTS.md`·`docs/`, 검증·발행 기록이 기준이다. Obsidian은 탐색·개인 메모·요약용이며 원본이나 작업 지침을 대체하지 않는다.
- 관련 작업 시작 시 위 노트를 참고하되, 오래된 요약과 현재 원본이 다르면 현재 원본을 우선한다. 사용자 요청에 따른 콘텐츠·코드·운영 변경을 완료한 경우에만 해당 프로젝트 구역에 확인일, 검증된 변경·결과, 원본 링크, 남은 일을 짧게 날짜별로 누적한다. 단순 조회·진단·검토 요청에는 노트를 쓰지 않는다.
- 공용 노트의 개인 메모·다른 프로젝트 구역·기존 기록을 덮어쓰지 않는다. 로컬 기록, 실제 확인한 상태, 미확인 사항을 구분하며 발행·배포 완료를 로컬 기록만으로 단정하지 않는다.
- 임용 개념·답안·교재 내용을 복사하거나 새로 번역하지 않고 검증된 원본 링크 위주로 연결한다. 이 레포의 용어·저작권 규칙은 그대로 적용한다.
- 토큰·세션·개인정보·구독자 데이터·대용량 미디어를 보관함에 복사하지 않는다. 원본 파일을 이동하거나 원본 폴더를 보관함 안에 symlink로 노출하지 않는다.
- 보관함이 없거나 접근할 수 없어도 원본 작업은 계속하고 노트를 갱신하지 못했음을 보고한다. 대체 보관함 생성, Sync·Publish·플러그인 설정은 별도 요청 없이 하지 않는다.
- 이 연계 방침은 외부 발행·배포·commit·push 권한을 추가하지 않는다. 기존 승인·검증·Git 정책을 따른다.
