# 저장소 구조 설계 (2026-11-07)

> 상태: 구조만 확정 단계. 코드는 설계 승인 후 작성.

## 확정한 결정 (2026-11-04)

| 항목 | 결정 | 이유 |
|---|---|---|
| 이름 | `agent-debrief` | debrief = 작업 후 보고. 같은 이름 저장소 1개(별 1) 있으나 유지 |
| 라이선스 | MIT | 플러그인·스킬 생태계 다수가 MIT, 가져다 쓰기 쉬움 |
| 커밋 이메일 | GitHub noreply (이 저장소에만 설정) | 개인 메일 비공개 |
| 공개 시점 | 비공개 저장소로 먼저 → 데모·README 준비되면 공개 전환 | 미완성 상태가 첫인상이 되는 것 방지 |

## 무엇을 만드나

여러 프로젝트 세션이 주고받은 결과를

1. **모으고** (메인 대화끼리 주고받은 메시지. 하위 에이전트는 v0.2)
2. **반박 검토하고** (답한 세션의 폴더 안에서만 읽을 수 있는 검토자가 그 폴더의 원본 파일로)
3. **3칸으로 브리핑하고** (확인됨 / 추가 확인 필요 / 기각)
4. **지도로 보여준다** (누가 누구에게 무엇을 보냈고, 무엇이 돌아왔고, 어디서 막혔나)

통로는 Claude Code 공식 기능(`SendMessage`, `ListAgents`, 에이전트 보기)을 그대로 쓴다.
이 플러그인은 그 위에 검증·묶음·지도만 얹는다.

## 폴더 배치

```
agent-debrief/
├─ .claude-plugin/
│  ├─ plugin.json            플러그인 이름·버전·설명·types 경로·`language` 옵션 (en·ko)
│  └─ marketplace.json       한 줄 설치용 (/plugin install agent-debrief --marketplace <owner>/<repo>)
├─ hooks/
│  ├─ hooks.json             {"modules": ["./register.tsx"]}
│  └─ register.tsx           진입점. 아래 src/ 를 연결만 한다
├─ src/                      기능별로 나눈 로직
│  ├─ i18n.ts                보이는 말 (영어 기본, `language` 가 `ko` 면 한국어) 과 저장 코드의 라벨
│  ├─ collect/               기록: session.send(보낼 때), session.receive(받을 때, `inbound`)
│  ├─ ledger/                기록부: $.store 저장 형식, 가림 처리, 보관·상한, 묶음 계산
│  ├─ verify/                반박 검토: 검토자 등록·실행, 검토자 알아보기(agent.list), 경로 가드(tool.call), 대신 허락(tool.check), 결과 검사
│  ├─ shield/                메인 대화 지키기: prompt.submit(보고 막기·검토 창), session.append(줄 고쳐 쓰기), 검토자에게 보내기 막기(tool.call SendMessage·session.send), 이어 하기 막기(agent.spawn), Poll·FetchInboxMessage·GetTask·ReadWidgetContext 막기, 메인 턴 보기(turn.start), ListAgents 결과 거르기, 검토자의 @ 읽기 막기(prompt.mention), 덧붙임 빼기(prompt.attachment)
│  ├─ brief/                 브리핑: 3칸 묶음, 터미널 알림(+toast)
│  └─ map/                   지도 패널: $.ui.open + ui.render(Pane)
├─ types/
│  └─ index.d.ts             $.state 값 계약 (패널이 읽는 값, 돌고 있는 검토 `reviews`·`refuterIds`, 받은 글 `inbound`, 보여 준 목록 `shownList`, 창 값 `brief`·`map`)
├─ tsconfig.json             타입 검사 설정 (package.json 은 두지 않음)
├─ tests/                    *.test.tsx — 합성 데이터만 사용
│  ├─ fixtures/              가짜 세션·가짜 메시지 (실제 기록 금지)
│  ├─ eval/
│  │  ├─ fixture-repo/       평가 시험용 고정 예제 저장소 (DESIGN §7 조건 15·16)
│  │  └─ run.mjs             평가 시험을 돌리는 스크립트 (플러그인 밖, Node 기본 모듈만)
│  └─ g9/
│     └─ build.mjs           관문 G9 의 시험 빌드 세 벌을 저장소 밖에 만드는 스크립트 (Node 기본 모듈만)
├─ docs/
│  ├─ STRUCTURE.md           이 문서
│  ├─ DESIGN.md              설계 + 완료 조건의 유일한 출처 (§7)
│  ├─ gates.md               관문 G1–G8 (구현 전)·G9 (구현 뒤) 절차·결과 기록 (✓ 작성됨)
│  ├─ THREAT-MODEL.md        위협과 대응
│  └─ adr/                   중요한 결정 기록 (0001-이름.md …)
├─ assets/                   데모 GIF·스크린샷 (README용)
├─ .github/
│  ├─ workflows/ci.yml       validate · 테스트 · gitleaks · 허용 목록 비교 (DESIGN §7 조건 1·2) (✓ 작성됨)
│  ├─ workflows/latest.yml   매주 가장 새 Claude Code 로 같은 검사 (gitleaks 없음, ✓ 작성됨)
│  ├─ dependabot.yml         GitHub Actions 버전 갱신 (✓ 작성됨)
│  ├─ CODEOWNERS
│  ├─ ISSUE_TEMPLATE/
│  └─ PULL_REQUEST_TEMPLATE.md
├─ .githooks/pre-commit      커밋 전 gitleaks 검사 (✓ 작성됨)
├─ .gitignore                (✓ 작성됨)
├─ .gitattributes            줄바꿈 LF 고정 (✓ 작성됨)
├─ .editorconfig             (✓ 작성됨)
├─ SECURITY.md               취약점 신고·데이터 처리 약속 (✓ 작성됨)
├─ README.md / README.ko.md  영어 기본 + 한국어 (✓ 작성됨)
├─ LICENSE                   MIT (✓ 작성됨)
├─ CONTRIBUTING.md
├─ CHANGELOG.md
├─ AGENTS.md                 기여하는 AI 에이전트용 규칙 (정본) (✓ 작성됨)
└─ CLAUDE.md                 "@AGENTS.md" 한 줄 (✓ 작성됨)
```

## 보안 원칙 → SECURITY.md 의 약속을 DESIGN.md §7 조건 번호에 잇는다

| SECURITY.md 의 약속 | 구현에서 지킬 것 | DESIGN §7 |
|---|---|---|
| 자체 네트워크·프로세스 호출 없음, 원격 측정 없음 | 훅·호출 허용 목록 | 조건 2 |
| 데이터가 가는 곳 (로컬 파일 + 검토 시 모델 회사) | 기록부는 `$.store`, 검토는 일반 하위 에이전트 | 조건 2·7 |
| 파일이 아니라 메시지만 저장, 알려진 키 모양 가림, 14일 삭제, 전부 지우기 | 글자 상한, 자르기 전 가림, evidence 는 `경로:줄`, 세 시점 정리, `clean all` | 조건 5·10·13·14 |
| 검토는 요청할 때만, 위험한 폴더 거부, 비용 상한 | 사람이 친 `/debrief run` 만 (`sdk` 거부, 켜는 설정 없음), 목록 줄이 실제로 그려졌을 때만, 창에 실제 경로, 2.1.318 보다 오래된 판·개발 판이면 멈춤 (그 뒤의 확인 안 된 판은 돌며 세션마다 한 번 알림), 드라이브 맨 위·홈·홈들의 부모·금지 이름 경로·부탁한 쪽 폴더와 겹침 거부 (링크 안에서 연 세션은 실제 위치로 보고, 엔진이 링크를 풀지 않았으면 링크 확인 실패로 거부), `maxTurns`·읽기 수·시간 상한 | 조건 7·8 n |
| 다른 세션 메시지는 신뢰 안 함 | 기록 훅은 원문으로 아무 동작 안 함, 검토자에게 감싸서 전달, 검토자 답이 메인 대화로 가는 것을 막음, 메인 대화가 검토자에게 보내는 것을 막음, 브리핑 본문·폴더는 창에만 (대화 글은 개수만), 끝난 검토자의 호출 거절, claim 은 따옴표 | 조건 2·3·4·8b·8 (q)·9·14a·16 |
| 검토자는 답한 폴더 안만 읽음, 수정·실행 불가 | 도구 3개, CLAUDE.md 안 봄, `cwd` 지정, 돌고 있는 검토는 `$.state` 가 정본 (기록부를 믿지 않음), 입력 칸 허용 목록, 실제 경로 가드 (폴더 안 판정은 글자 그대로, 금지 이름은 대소문자·유니코드 별칭 무시), 대상 폴더 밖 철자는 `stat` 하지 않음, 가드·처리기 실패 시 거절, Grep·Glob 결과를 실제 경로로 거르기, 검토자의 `@` 읽기 거절·엔진이 붙이는 글 빼기 | 조건 2·7·8·9·16 |
| 권한 질문 하나만 대신 답함 | 검토자의 폴더 안 읽기 전용 호출 + core 의 "아직 허락 안 됨" 글(그 경로, 규칙·훅·플러그인 없음)만 allow, deny·사람 규칙·다른 플러그인 ask·도구 자신의 검사·조직 상한은 그대로 | 조건 8a |
| 알림은 개수만 | 60자 이하, 원문·claim·reason 없음 | 조건 12 |
| 의존성 0 | `plugin.json` dependencies 없음, `package.json` 없음 | 조건 1 |
| 공급망 | GitHub Actions 는 커밋 SHA 로 고정 | dependabot 갱신 PR |
| 개인정보 | 커밋 이메일 noreply, 개인 경로·실제 기록 금지 | pre-commit gitleaks + 공개 전 비밀 검사 + 사람 검토 |

## 타입 검사 (DESIGN §7 조건 1 에서 정하라고 한 것)

`.claude-plugin/types/` (엔진의 API·도구 형식 파일) 는 엔진이 모드를 불러올 때 쓰고 저장소에는 두지 않는다 (`.gitignore`). 그래서:

- 로컬: 플러그인 작성 스킬이 쓰는 형식 파일 (`claude-code.d.ts`) 과 도구 형식 파일을 `.claude-plugin/types/claude-code/index.d.ts`·`.claude-plugin/types/claude-code-tools/index.d.ts` 로 복사한 뒤 `npx -y -p typescript@5.6.3 tsc -p .`.
- `node scripts/check-plugin.mjs` 는 허용 목록 비교 (조건 2), 소스 규칙, `claude plugin test .` 를 언제나 돌리고, 형식 파일이 놓여 있을 때만 `tsc` 를 돌린다 (없으면 건너뛴다고 출력).
- CI 는 형식 파일을 만들 방법이 없으므로 (엔진이 대화형으로 불러올 때만 씀) `tsc` 없이 나머지를 돌린다. 형식 파일 기준 타입 검사는 릴리스 전 로컬에서 한다.

## CI (`.github/workflows/ci.yml`, 2026-11-09; `latest.yml`, 2026-11-22)

- `latest.yml`: 매주 월요일 00:00 UTC (와 손으로 돌리기) 에 가장 새 Claude Code (`@latest`) 로 `ci.yml` 과 같은 `check-plugin.mjs` 를 돌린다 (비밀 검사는 빼고): `plugin validate` 가 알리는 훅·호출 이름 맞추기와 그 판의 시험 도구로 플러그인 시험. 시험은 엔진 사건을 손으로 만들고 `tsc` 는 돌지 않으므로 사건 모양이 바뀐 것은 보이지 않는다. 실제 세션과 모델은 쓰지 않는다. 실패하면 GitHub 이 일정을 마지막으로 고친 사람에게 메일을 보낸다. 공개 저장소에서 60일 동안 활동이 없으면 GitHub 이 일정 실행을 끈다 (DESIGN.md §③ "시험한 엔진 버전").

- `ci.yml` 이 하는 일 (아래 줄들은 `ci.yml` 이야기다): gitleaks 로 기록 전체 비밀 검사 → Claude Code CLI 설치 → `node scripts/check-plugin.mjs` (조건 1·2, `tsc` 는 건너뜀).
- Actions 는 커밋 SHA 로 고정했다. `gh api repos/<owner>/<repo>/releases/latest` 로 태그를, `gh api repos/<owner>/<repo>/git/ref/tags/<tag>` 로 SHA 를 얻었고, 두 태그 모두 `object.type` 이 `commit` 이었다 (주석 태그가 아니므로 이 SHA 가 커밋이다): `actions/checkout` v7.0.1 (2026-07-20), `actions/setup-node` v7.1.0 (2026-10-08). `dependabot.yml` 이 갱신 PR 을 연다. gitleaks 는 Action 대신 릴리스 파일을 받아 SHA-256 을 맞춘 뒤 돌린다 (v8.30.1, 2026-03-21. 해시는 그 릴리스의 `gitleaks_8.30.1_checksums.txt` 를 `gh release download` 로 받아 읽음).
- Claude Code CLI 는 `2.1.325` 로 고정한다 (관문을 돌린 버전 중 가장 새것, `src/config.ts` 의 `VERIFIED_VERSIONS`. 2026-11-16 전에는 2.1.318). 로그인 없이 `plugin validate`·`plugin test` 가 도는 것을 빈 설정 폴더로 확인했다.
- README 의 `CLAUDE_CODE_PLUGIN_DIRS` (모든 세션에 플러그인 불러오기) 근거: 플러그인 작성 스킬 `reference.md` 72행 (R 72, 2.1.318). 플랫폼의 경로 목록 구분자로 나눈 절대 경로, 프로세스 환경이나 `~/.claude/settings.json` 의 `env` 칸 (프로젝트 설정은 안 됨). 실제 세션에서는 2026-11-18 에 2.1.325, Windows 로 확인했다 (셸 변수·`CLAUDE_CONFIG_DIR` 의 `settings.json` `env` 둘 다, 경로 하나, 명령만. 나머지는 미확인, `docs/gates.md`). G9 는 그 변수를 비우고 `--plugin-dir` 로 돈다.
- **러너는 Windows 다.** 시험의 합성 경로가 Windows 모양 (`C:/work/...`) 인데, Linux 에서는 엔진이 그 경로를 상대 경로로 보고 현재 폴더를 앞에 붙인 뒤 `fs.stat` 훅에 넘긴다 (2026-11-09, WSL Ubuntu 22.04, 2.1.318·2.1.319 모두: `/tmp/…/repo/C:/work/answerer/src/a.ts`). 그래서 Linux 에서는 232개 중 29개가 실패한다. 플러그인 잘못이 아니라 시험 자료의 모양 때문이다.
- Linux 에서 Linux 경로로는 가드가 맞게 동작함을 한 번 확인했다 (같은 날, 임시 시험 하나): 대상 `/home/u/answerer` 안은 허락, 폴더 밖·`..`·`.env`·폴더 밖으로 가는 링크·상대 경로는 거절, `stat` 은 폴더 안 철자에만. 이 시험은 저장소에 두지 않았다 (Windows 에서는 같은 이유로 POSIX 경로가 바뀐다). G9 와 사람 확인은 Windows 에서 돈다. Linux·macOS 에서의 실제 세션 동작은 **미확인** 이다.

## 미확인 항목

DESIGN.md §8 과 §7 관문 G1–G9 에 있다.

## 공개 절차 (나중, 순서 고정)

공개 직전에만 한다: 비밀 검사 도구(scan_secrets) → 사람이 파일 전부 읽기 → 커밋 → `gh repo create` (공개/비공개는 그때 결정).
