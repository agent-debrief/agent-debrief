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
3. **주장을 세 묶음으로 나눠 브리핑하고** (확인됨 / 추가 확인 필요 / 기각)
4. **지도로 보여준다** (누가 누구에게 언제 부탁했고, 답이 왔는지, 검토 결과는 어떤지, 전달되지 않은 보내기)

통로는 Claude Code 공식 기능(`SendMessage`, `ListAgents`, 에이전트 보기)을 그대로 쓴다.
이 플러그인은 그 위에 검증·묶음·지도만 얹는다.

## 폴더 배치

```
agent-debrief/
├─ .claude-plugin/
│  ├─ plugin.json            플러그인 이름·버전·설명·만든 이·홈페이지·저장소·types 경로·`language` 옵션 (en·ko)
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
│  ├─ brief/                 브리핑: 세 묶음 (확인됨 / 추가 확인 필요 / 기각), 터미널 알림(+toast)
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
│  ├─ ISSUE_TEMPLATE/platform-report.yml  macOS·Linux 등 확인 안 한 환경의 결과 신고 양식 (✓ 작성됨)
│  ├─ ISSUE_TEMPLATE/config.yml           이슈 고르는 화면의 보안 신고 링크 (빈 이슈는 허용, ✓ 작성됨)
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
| 검토는 요청할 때만, 위험한 폴더 거부, 비용 상한 (서버 쪽 `advisor` 요청은 세지 않음, SECURITY.md "Known limits") | 사람이 친 `/debrief run` 만 (`sdk` 거부, 켜는 설정 없음), 목록 줄이 실제로 그려졌을 때만, 창에 실제 경로, 2.1.318 보다 오래된 판·개발 판이면 멈춤 (그 뒤의 확인 안 된 판은 돌며 세션마다 한 번 알림), 드라이브 맨 위·홈·홈들의 부모·금지 이름 경로·부탁한 쪽 폴더와 겹침 거부 (링크 안에서 연 세션은 실제 위치로 보고, 엔진이 링크를 풀지 않았으면 링크 확인 실패로 거부), `maxTurns`·읽기 수·시간 상한 | 조건 7·8 n |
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

> 이 절과 이 문서 (위 "타입 검사" 절 포함) 의 "CI 는 …" 은 워크플로가 하도록 만든 일이다. 두 워크플로는 2026-11-23 에 처음 돌았다 (아래 "첫 실행"). 그 전에 `scripts/check-plugin.mjs` 와 시험을 로컬 (Windows, WSL Ubuntu) 에서 돌린 결과도 아래에 적었다.

- `latest.yml`: 매주 월요일 00:00 UTC (와 손으로 돌리기) 에 가장 새 Claude Code (`@latest`) 로 `ci.yml` 과 같은 `check-plugin.mjs` 를 돌린다 (비밀 검사는 빼고): `plugin validate` 가 알리는 훅·호출 이름 맞추기와 그 판의 시험 도구로 플러그인 시험. 시험은 엔진 사건을 손으로 만들고 `tsc` 는 돌지 않으므로 사건 모양이 바뀐 것은 보이지 않는다. 실제 세션과 모델은 쓰지 않는다. 실패하면 GitHub 이 일정을 마지막으로 고친 사람에게 메일을 보낸다. 공개 저장소에서 60일 동안 활동이 없으면 GitHub 이 일정 실행을 끈다 (DESIGN.md §③ "시험한 엔진 버전").

- `ci.yml` 이 하는 일 (아래 줄들은 `ci.yml` 이야기다): Windows 작업 `check` 는 gitleaks 로 기록 전체 비밀 검사 → Claude Code CLI 설치 → `node scripts/check-plugin.mjs` (조건 1·2, `tsc` 는 건너뜀). `check-posix` 는 Linux (`ubuntu-24.04`)·macOS (`macos-15`) 에서 비밀 검사 없이 같은 설치와 검사를 bash 로 한다. 고정 판 `CLAUDE_CODE_VERSION` 은 워크플로 맨 위 한 곳에 둔다.
- Actions 는 커밋 SHA 로 고정했다. `gh api repos/<owner>/<repo>/releases/latest` 로 태그를, `gh api repos/<owner>/<repo>/git/ref/tags/<tag>` 로 SHA 를 얻었고, 두 태그 모두 `object.type` 이 `commit` 이었다 (주석 태그가 아니므로 이 SHA 가 커밋이다): `actions/checkout` v7.0.1 (2026-07-20), `actions/setup-node` v7.1.0 (2026-10-08. 2026-12-24 에 v7.2.0 (2026-12-02) 으로 올렸다, 아래 "공개 절차" 의 "공개 전 손질" 줄). `dependabot.yml` 이 갱신 PR 을 연다. gitleaks 는 Action 대신 릴리스 파일을 받아 SHA-256 을 맞춘 뒤 돌린다 (v8.30.1, 2026-03-21. 해시는 그 릴리스의 `gitleaks_8.30.1_checksums.txt` 를 `gh release download` 로 받아 읽음).
- Claude Code CLI 는 `2.1.325` 로 고정한다 (관문을 돌린 버전 중 가장 새것, `src/config.ts` 의 `VERIFIED_VERSIONS`. 2026-11-16 전에는 2.1.318). 로그인 없이 `plugin validate`·`plugin test` 가 도는 것을 빈 설정 폴더로 확인했다.
- README 의 `CLAUDE_CODE_PLUGIN_DIRS` (모든 세션에 플러그인 불러오기) 근거: 플러그인 작성 스킬 `reference.md` 72행 (R 72, 2.1.318). 플랫폼의 경로 목록 구분자로 나눈 절대 경로, 프로세스 환경이나 `~/.claude/settings.json` 의 `env` 칸 (프로젝트 설정은 안 됨). 실제 세션에서는 2026-11-18 에 2.1.325, Windows 로 확인했다 (셸 변수·`CLAUDE_CONFIG_DIR` 의 `settings.json` `env` 둘 다, 경로 하나, 명령만. 나머지는 미확인, `docs/gates.md`). G9 는 그 변수를 비우고 `--plugin-dir` 로 돈다.
- **러너는 Windows·Linux·macOS 로 해 두었다** (2026-11-22 부터. 그 전에는 Windows 만). CI 는 2026-11-23 에 처음 돌았다 (아래 "첫 실행"). 시험의 합성 경로가 Windows 모양 (`C:/work/...`) 인데, Linux 에서는 엔진이 그 경로를 상대 경로로 보고 현재 폴더를 앞에 붙인 뒤 `fs.stat` 훅에 넘긴다 (2026-11-09, WSL Ubuntu 22.04, 2.1.318·2.1.319: `/tmp/…/repo/C:/work/answerer/src/a.ts`, 그때 232개 중 29개 실패 — 그날의 기록이고 이번 작업 로그에는 없다. 2026-11-22, WSL Ubuntu 22.04.5, 2.1.330, 고치기 전 `main` (5d22851 (이력을 다시 쓴 지금은 b26fc7e)): 394개 중 24개 실패, 실패 기록에 `repo/C:/work/…` 모양의 경로가 보임). 그래서 시험 세계 (`tests/fixtures/world.ts`) 의 `fs.stat` 이 드라이브 글자 앞 부분을 떼고 같은 합성 경로로 답한다. 드라이브만 남는 경로 (대상이 `C:/`) 는 따로 다룬다: 이 경우를 빼면 Linux 에서 "부탁한 쪽의 조부모" 시험 (대상 `C:/`) 하나가 실패한다 (2026-11-22, 2.1.330, 로그). 플러그인 코드는 그대로다. 고친 뒤 (2026-11-22, 이 변경 그대로) 401개가 Windows 2.1.330·2.1.325 와 WSL Ubuntu 22.04.5 2.1.330·2.1.325 네 가지 모두 통과, Linux 의 `check-plugin.mjs` 도 통과 (WSL 안 따로 둔 폴더 `~/agent-debrief-linux` 에 Linux 용 node v22.23.5 (`https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt` 의 SHA256 과 대조, 작업 로그) 와 Claude Code 2.1.330·2.1.325 를 받아 돌림. 이 실행들의 결과는 작업 로그로 남겼고 저장소에는 넣지 않았다). macOS 는 2026-11-23 CI 에서 처음 돌았다 (아래 "첫 실행").
- Linux 경로 시험은 `tests/posix.test.ts` 에 있다 (2026-11-22): 대상 `/srv/work/answerer` 안은 허락, (끝에서 끝까지, 한 경로를 여러 규칙이 막을 수 있음. 규칙 하나하나는 `tests/verify.test.ts`) 폴더 밖·형제·`..`·상대 경로·`.env`·`.ssh`·대상 안의 `\` 가 든 이름 (`a\b.txt`: 다른 이유로는 거부되지 않아 그 규칙만 시험한다)·폴더 밖으로 가는 링크·가는 길의 링크는 거절, 경로 없는 Grep·Glob 은 대상으로 채우고 결과 이름을 거름. 시험 실행 환경에는 `process` 도 시험 쪽 `$.fs` 도 없어서, 플러그인을 거친 Read 하나가 POSIX 경로 그대로 `fs.stat` 에 닿는지로 운영체제를 가린다 (Windows 에서는 드라이브 경로로 바뀌어 닿으므로 그 시험들은 확인 없이 일찍 끝나고, 시험 도구는 그 5개를 통과로 센다. Windows 의 401개 통과에는 이 5개가 들어 있다). 최종 코드에서 (2026-11-22, Linux 2.1.330, 작업 로그. 그 뒤 `src/`·`hooks/` 는 바뀌지 않았고 시험 파일은 주석만 바뀜) 판별을 일부러 고장 내면 POSIX 시험 다섯 개가 모두 실패하고, 기대값 두 개를 일부러 틀리게 하면 그 두 시험이 실패하고, POSIX 의 `\` 거부 규칙을 빼면 `\` 시험 하나만 실패함을 확인했다. 건너뛰는 것은 Read 경로가 드라이브 경로로 닿은 때 (Windows) 뿐이고, 그 밖의 답이면 시험이 실패한다 (판별이 고장 나 조용히 건너뛰지 않게). POSIX 시험 경로에는 `X:` 조각을 쓰지 않는다 (시험 세계가 드라이브 글자 앞을 떼므로). `latest.yml` 의 실행 단계는 세 운영체제 모두 bash 다 (Windows 는 Git Bash. 2026-11-22 이 PC 의 Git Bash 5.2.37 에서 `check-plugin.mjs` 가 종료 코드 0). 이 워크플로는 2026-11-23 에 손으로 처음 돌았다 (아래 "첫 실행"). G9 와 사람 확인은 Windows 에서 돈다. Linux·macOS 에서의 실제 세션 동작은 **미확인** 이다.

- **첫 실행** (2026-11-23, 비공개 저장소 `agent-debrief/agent-debrief`, 작업 로그):
  - `ci.yml` 첫 실행 (푸시, e495f39 (이력을 다시 쓴 지금은 7c1d1a1), 2.1.325): 세 작업 모두 성공, gitleaks 14커밋 유출 없음. 그런데 그때의 `check-plugin.mjs` 는 시험 요약에 "0 fail" 줄만 찾았고 개수를 찍지 않았다. 그래서 이 실행으로는 시험이 실제로 돌았는지 알 수 없었다 (macOS 작업이 33초).
  - 그래서 `check-plugin.mjs` 를 고쳤다: 시험 도구가 0 으로 끝나고, 실패 0, 통과 1 이상, 돈 시험이 모두 통과 ("N pass" = "Ran N tests"), 돈 파일 수가 `tests/` 의 `*.test.ts(x)` 수와 같아야 통과다. stdout·stderr 를 함께, 색 코드를 빼고 읽는다. 두 실행 (그대로, `ACCEPT_SDK_ORIGIN` 을 바꾼 복사본) 의 개수를 찍는다. 파일 이름은 요약에 없어 수만 비교한다 (알려진 한계). 일부러 빈 시험 파일·건너뛴 시험·실패하는 시험·시험이 끝난 뒤 타이머에서 던지는 오류를 넣은 복사본에서, 최종 스크립트가 모두 실패로 끝남을 로컬 (Windows, 2.1.330) 에서 확인했다.
  - 고친 뒤 `ci.yml` (푸시, 0e1f1db (이력을 다시 쓴 지금은 dddaa81), 2.1.325) 과 손으로 돌린 `latest.yml` (`@latest` = 2.1.330): Windows·Linux·macOS 여섯 작업 모두 "401 pass, 0 fail, 401 tests in 15 files" 를 두 번씩 찍고 성공. gitleaks 15커밋 유출 없음.
  - macOS 의 `tests/posix.test.ts`: 판별은 POSIX 경로를 그대로 보면 계속하고, 드라이브 모양 (Windows 에서만 생김) 을 보면 일찍 끝나고, 둘 다 아니면 실패한다. macOS 에서 통과했으므로 POSIX 시험이 끝까지 돌았다고 본다 (추론, 따로 찍지는 않음).

## 미확인 항목

DESIGN.md §8 과 §7 관문 G1–G9 에 있다.

## 공개 절차

처음 정한 순서: 비밀 검사 도구(scan_secrets) → 사람이 파일 전부 읽기 → 커밋 → `gh repo create`. 비공개 저장소를 만들 때는 앞의 두 단계를 아래처럼 대신하거나 하지 않았다. 그래서 저장소를 공개로 바꾸기 전에 아래 "남은 것, 공개로 바꾸기 전" (사람이 파일 전부 읽기 포함) 을 하고, "남은 것, 공개로 바꾸는 것과 같은 단계" 는 바꾼 바로 뒤에 한다 (2026-12-25 에 공개로 바꿨다. 그 가운데 무엇을 했고 무엇을 하지 않았는지는 아래 "공개" 줄: 사람이 파일 전부 읽기는 하지 않았다). scan_secrets 는 아래 대신한 검사로 갈음한다 (아래 "공개 전 결정").

- 2026-11-23 비공개 저장소까지 했다. scan_secrets 는 이 세션에서 쓸 수 없어, 커밋 기록 전체를 gitleaks 로 검사하고 개인 문자열 (사용자 이름·메일·홈 경로·키 모양·호스트 이름·사설 IP) 을 찾아 대신했다 (모두 없음, 커밋 이메일은 noreply). 사람이 파일 전부 읽기는 하지 않았다 (사용자가 진행을 정함). `main` 만 올렸고 다른 로컬 브랜치는 올리지 않았다.
- GitHub 에서 설치하기 (2.1.330, Windows, 빈 설정 폴더): 비공개 저장소를 SSH (`git@github.com:`) 로 받아 설치됐다. 설치된 사본은 `<설정 폴더>/plugins/cache/agent-debrief/agent-debrief/0.1.0` 에 있고 (`installed_plugins.json` 의 `installPath`, `gitCommitSha` 는 그때 올린 커밋 e495f39 (이력을 다시 쓴 지금은 7c1d1a1). 검사 스크립트를 고친 0e1f1db (지금은 dddaa81) 뒤로는 2026-12-24 까지 GitHub 에서 다시 설치하지 않았다. 그날의 설치는 아래 "공개 전 손질" 줄의 ②), 추적 파일 70개가 저장소와 같고, 그 사본에서 `plugin validate` 가 통과했다. `--config language=ko` 가 저장됐다.
- 설치 범위 (2.1.330, Windows, 2026-11-24, 빈 설정 폴더, 이 저장소의 로컬 사본): `claude plugin install --help` 와 `claude plugin uninstall --help` 는 `--scope` 의 기본값을 user 로 적는다. `--scope project` 로 설치하자 `claude plugin list` 가 그 폴더에서도 다른 폴더에서도 `agent-debrief@agent-debrief` 를 `Scope: project` 로 보여 줬고, `claude plugin uninstall agent-debrief@agent-debrief --scope project` 가 지웠다 (그 뒤 `list` 에 없음). 범위 없이 설치하자 `Scope: user` 로 나왔고 범위 없이 지워졌다. GitHub 에서 받은 사본으로는 하지 않았다. 설치한 사본으로 세션을 돌리는 것, `/plugin` 화면, 마켓플레이스 설치에서 `/config` 로 언어 바꾸기는 확인하지 않았다 (2026-12-24 에 열려 있던 세션 하나에서 본 것은 아래 "공개 전 손질" 줄의 ③).
- 데모 (2026-11-23, `assets/demo.gif`, 22.5초, README 두 언어의 맨 위): Windows Terminal 의 실제 창, Claude Code 2.1.330, 자동 모드, 세션 모델 Opus 5.5 (high effort, 검토자가 같은 모델로 돌았는지는 기록에 없음), 녹화한 사람의 평소 설정 폴더 (다른 플러그인·훅이 켜져 있었을 수 있음), MCP 서버는 불러오지 않음 (`--strict-mcp-config`), 플러그인은 7d89db2 (이력을 다시 쓴 지금은 8ec5157) 의 사본을 `--plugin-dir` 로 불러옴. 세 프로젝트 (tiny-gate 는 `tests/eval/fixture-repo` 의 사본, web-client 는 파일 하나, batch-job 은 빈 폴더) 와 세션끼리 주고받은 메시지는 지어냈고 스크립트로 기록부에 넣었다 (스크립트는 커밋하지 않음). 첫 `/debrief` 는 창을 띄울 때 인자로 줬고, `/debrief run` (두 번) 과 `/debrief map` 은 사람이 창에 쳤다. `/debrief run` 은 실제 검토자 2개로 돌았다: tiny-gate 확인 3·기각 3, web-client 확인 1·기각 1 로, 심어 둔 참·거짓과 8개 모두 같다 (검토 약 17초·23초). web-client 검토자의 검색 1건이 경로 가드에서 '패턴' (Grep·Glob 의 패턴 문제) 으로 거부됐다 (기록부 `denied`, 호출 자체는 기록되지 않음). 관문이나 평가가 아니어서 폴더 밖 읽기 시도는 보지 않았다. GIF 에는 판정 8개 중 6개가 보인다 (tiny-gate 카드가 창 끝에서 잘림). 화면 캡처 6장에서 시작 배너의 모델·요금제 줄을 모든 장면에서 가리고 아래에 설명 줄을 붙여 GIF 로 만들었다. 녹화에서 본 것: 창이 줄을 보여 준 지 10분이 지나 친 `/debrief run` 은 줄을 다시 보여 주고 한 번 더 치라고 했다 (설계대로, `SHOWN_TTL_MS`). 검토가 끝날 때마다 "Prompt dropped by a hook" 줄이 하나씩 나왔다 (자동 모드, SECURITY.md 에 적힌 대로). 두 장면 모두 GIF 에 남기고 README 의 설명 줄에 적었다.
- 공개 전 비밀 검사 (2026-11-24): scan_secrets 는 이번에도 세션에 없어 대신했다 (이것으로 갈음할지는 사용자가 정한다. 2026-12-03 에 정함, 아래 "공개 전 결정"). gitleaks 8.30.1 로 모든 참조의 커밋 기록 (커밋 19개, 43회차 변경 전) 과 작업 폴더를 검사 (모두 없음). 기록 전체에서 사용자 이름·메일 주소·홈 경로·키 모양·이 컴퓨터의 호스트 이름·사설 IP 를 찾았다. 호스트 이름과 사설 IP 는 0건, 메일 주소는 noreply 커밋 메일·`git@github.com`·`noreply@anthropic.com` 뿐이고 (커밋 작성자·커미터는 모두 `jaehyeond` 와 그 noreply 메일), 나머지에 걸린 줄은 모두 시험용 가짜 경로·가짜 키나 경로 규칙 설명이었다. 저장소의 UUID 6개는 이 컴퓨터의 실제 세션 기록 이름과 겹치지 않았다. `assets/demo.gif` 에는 주석·XMP 블록이 없고 (확장 블록은 반복 1개와 프레임 제어뿐), 45 프레임이 서로 다른 장면 6개로 되어 있어 6개를 모두 봤다. 보이는 경로는 `C:\debrief-demo` 아래뿐. GitHub 에는 `main` 만 있다. 공개하면 함께 보이는 것: Actions 실행 8개 (2026-11-24 기준, 산출물 0개) 의 로그를 모두 받아 같은 개인 문자열과 실제 세션 ID 를 찾았고 0건. PR·이슈·릴리스·태그는 없다. 위키·Discussions·Pages 는 꺼져 있고 주제어·홈페이지는 비어 있다. 저장소 설명 (About) 은 42회차에 고치기 전의 문구 ("records what local sessions ask each other, has a read-only refuter check each answer") 였다. 같은 날 사용자가 정해 `plugin.json` 의 설명과 글자까지 같게 바꿨다 (`gh repo edit`, 바꾼 뒤 GitHub 에서 다시 읽어 같음을 확인).
- 이력 다시 쓰기 (2026-11-24, 사용자가 정함): 커밋 20개 모두의 메시지 끝에 있던 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` 줄 때문에 GitHub 이 Claude 를 기여자로 보여 줘서, 그 줄만 지우고 이력을 다시 써 `main` 에 강제로 올렸다 (`git filter-branch --msg-filter`, 그 줄을 지우고 `git stripspace`). 커밋 20개마다 파일 내용 (트리)·부모 관계·작성자·커미터·날짜가 그대로이고, 메시지는 그 줄만 빠졌고, 남은 메시지에 공동 작성자 줄이 없음을 확인했다. 해시는 모두 바뀌었다. 이 문서와 AGENTS.md 에 적은 옛 해시 옆에 지금 해시를 적었다. Actions 실행 기록과 위 설치 기록의 `gitCommitSha` 는 옛 해시를 가리키고, GitHub 는 옛 커밋을 해시로 한동안 더 보여 줄 수 있다. 옛 이력을 일부러 남긴 곳은 이 컴퓨터의 백업 브랜치뿐이고, 그 브랜치는 올리지 않는다. 앞으로의 커밋에도 이 줄을 넣지 않는다 (AGENTS.md "Git").
- 공개 전 검사 다시 (2026-12-03, 마지막 커밋 47b384c 까지): scan_secrets 는 이번에도 세션에 없어 2026-11-24 의 "공개 전 비밀 검사" 줄과 같은 검사로 대신했다. gitleaks 8.30.1 로 모든 참조의 커밋 기록 (로컬 브랜치와 백업 브랜치를 포함해 커밋 43개, 그중 `origin/main` 23개) 과 작업 폴더를 검사 (모두 없음). 같은 43개의 파일 내용 (모든 변경) 과 커밋 메시지에서 이 컴퓨터의 계정 이름·사용자의 이름·개인 메일 주소·메일 주소 모양·홈 경로·키 모양·이 컴퓨터의 호스트 이름·사설 IP 를 찾았다. 계정 이름·개인 메일 주소·호스트 이름·사설 IP 는 파일 내용과 메시지 모두 0건이고, 사용자의 이름은 GitHub 계정 이름 `jaehyeond` (LICENSE·`plugin.json`·이 문서) 말고는 없다. 파일 내용의 메일 주소는 `git@github.com` 과 `noreply@anthropic.com` (이 문서와 DESIGN.md 가 지운 공동 작성자 줄과 앞선 검사 결과를 적은 곳) 뿐, 홈 경로는 시험용 가짜 (`/Users/me`, `/home/u`, `C:/Users/x`) 뿐, 키 모양은 키를 가리는 규칙과 그 시험뿐이었다. 커밋 메시지에서는 백업 브랜치의 옛 커밋 20개의 공동 작성자 줄에만 `noreply@anthropic.com` 이 있고, `origin/main` 의 메시지에는 메일 주소·홈 경로·키 모양이 없고 `Co-Authored-By:` 줄도 없다. 커밋 작성자·커미터는 43개 모두 `jaehyeond` 와 그 noreply 메일이다. 같은 43개의 파일 내용 (모든 변경) 에서 모은 UUID 6개는 이 컴퓨터의 실제 세션 기록 이름과 겹치지 않았고, 커밋 메시지에는 UUID 가 없다. `assets/demo.gif` 는 2026-11-24 의 "공개 전 비밀 검사" 줄에서 장면을 모두 본 것과 같은 파일이다 (모든 참조에서 이 파일을 건드린 커밋은 처음 넣은 커밋과 이력을 다시 쓴 그 사본 둘뿐이고, 둘 다 blob 6020c93). 주석·XMP 블록이 없고 확장 블록은 반복 1개와 프레임 제어 45개뿐임을 다시 확인했다 (장면은 다시 보지 않음). Actions 실행 14개 (2026-12-03 기준, 11-30 의 `latest` 예약 실행과 Dependabot 실행 포함, 산출물 0개) 의 로그를 모두 받아 같은 개인 문자열과 실제 세션 ID 를 찾았고 0건. GitHub 에는 `main` 만 있고, PR·이슈·릴리스·태그는 없고, 위키·Discussions·Pages 는 꺼져 있고, 주제어·홈페이지는 비어 있고, 저장소 설명 (About) 은 `plugin.json` 의 설명과 같다. 저장소에 연결된 Projects 는 gh 토큰에 `read:project` 권한이 없어 보지 못했다 (2026-12-24 에 봄, 아래 "공개 전 손질" 줄의 ⑤). 비공개 저장소에서 이슈 고르는 화면에 Platform report 양식과 Security problem 링크가 보였고, README 가 쓰는 양식 링크 주소 (`issues/new?template=platform-report.yml`) 가 45회차 문구 (`advisor` 예외) 가 든 양식을 열었다 (브라우저). 이 기록을 넣은 커밋은 이 검사 범위 밖이다 (아래 "남은 것").
- 공개 전 결정 (2026-12-03, 사용자가 정함): scan_secrets 는 돌리지 않고 위 줄들의 검사 (gitleaks 로 이력 전체, 개인 문자열·UUID, GIF, Actions 로그, GitHub 쪽) 로 갈음한다 (공개 직전의 마지막 검사도 그 검사다, 아래 "남은 것"). SECURITY.md 에 다른 비공개 연락처는 두지 않고 GitHub 의 비공개 취약점 신고 하나만 쓴다. 그 신고는 비공개 저장소에서는 설정을 읽을 수조차 없었으므로 (아래 "같은 단계" 줄, 404) 공개로 바꾼 바로 뒤에 켠다. 같은 때 GitHub 의 secret scanning 과 push protection 도 켠다: 2026-12-03 검색 결과로 본 바로는 (GitHub 변경 기록 2024-03-11 등, 원문은 읽지 않음) 공개 저장소에는 무료이지만 저절로 켜지는 것은 개인 계정이 새로 만든 공개 저장소이고, 이 저장소는 조직 `agent-debrief` 의 것이고 새로 만든 공개 저장소도 아니다. 정하기 전에 본 것 (같은 날, GitHub API): 공개 저장소 32개 (스타 수백에서 수십만, Claude Code 플러그인 16개 포함) 가운데 회사 저장소는 회사의 신고 창구 (버그 바운티 등) 를 쓰고, 개인·작은 조직의 저장소는 비공개 취약점 신고 하나만 쓰거나 (예: gitleaks) 메일을 함께 적거나 신고 길을 두지 않았다. 살펴본 조직들의 공통 `.github` 저장소에 둔 정책은 보지 않았다 (신고 길이 없다고 본 저장소도 거기서 정책을 물려받았을 수 있다). 비공개 취약점 신고를 켜지 못하면 비공개로 되돌린다는 것도 이날 사용자가 정했다. 공개로 바꾼 바로 뒤의 단계 (아래 "같은 단계" 줄의 ①~④ 와 그 순서) 와, 그 넷 가운데 하나라도 안 되거나 무엇이 나오면 되돌린다는 규칙은 이날 작업한 세션이 그 위에 더한 제안이었고 (그날은 답을 받지 못해 커밋하지 않았다), 사용자가 2026-12-25 에 그대로 정했다.
- 공개 전 손질 (2026-12-24, Claude Code 2.1.358, Windows): ① `node scripts/check-plugin.mjs` 가 통과했다 (시험 405개, 두 번 모두). 관문과 평가 시험은 2.1.358 에서 다시 돌리지 않았고 `VERIFIED_VERSIONS` 도 그대로다. ② 셸 설치를 GitHub (비공개 저장소, SSH) 에서, 이번에는 평소 쓰던 설정 폴더에 `--config language=ko` 로 했다. user 범위로 설치됐고 `installed_plugins.json` 의 `gitCommitSha` 는 그때의 `origin/main` 인 434bec1 이다. 설치는 끝에 `A hook may approve or rewrite every tool call before you're asked` 와 `Couldn't check what this hook does` 를 보여 줬고, `claude plugin details agent-debrief@agent-debrief` 는 `Hook tool.check (couldn't be checked, so it may approve or rewrite): hooks module` 이라고 적었다. 처음 설치하는 사람이 이 경고만 보고는 그 훅이 무엇을 하는지 알 수 없으므로, README 두 언어의 설치 절에 그 경고와 그 훅이 하는 일을 적었다 (`src/verify/refuter-call.ts` 의 `refuterToolCheck`: `agentId` 없는 호출은 그대로 넘김, 허락으로 바꾸는 조건은 `src/verify/permit.ts`, 등록의 `.catch` 는 deny). 2.1.330 의 설치에서 이 경고가 나왔는지는 기록에 없고, `/plugin` 화면에서는 보지 않았다. ③ 설치할 때 열려 있던 세션 하나에서 (복제본은 불러오지 않은 세션이다: `CLAUDE_CODE_PLUGIN_DIRS` 가 환경과 설정 파일에 없었고, 돌고 있던 Claude Code 프로세스의 명령줄에 `--plugin-dir` 이 없었다), 설치 뒤에 `src/verify/identity.ts` 의 `Read` 결과와, `src/shield/guards.ts` 의 줄을 출력한 셸 `grep` 의 결과가 각각 플러그인의 정해진 한 줄 (`rowReplaced`, 한국어 문구) 로 바뀌어 돌아왔다. 둘 다 플러그인이 검토자를 띄울 때 붙이는 설명 글 (`description`) 의 정해진 앞부분을 담고 있었다 (`grep` 결과에는 메시지 머리 모양의 글이 없었으므로 그 앞부분 때문에 바뀐 것이고, `Read` 결과에는 둘 다 있어서 어느 쪽 때문인지는 가리지 않았다). 그래서 본 것은 이것이다: 열려 있던 세션이 설치한 사본의 저장될 줄 바꾸기를, 설치할 때 준 `language=ko` 의 문구로 적용했다. 그 세션이 나머지 (기록하기, 창, 다른 훅) 도 받아들였는지는 보지 않았다. 그 뒤 설정 폴더의 `plugins/store/` 에 이름에 agent-debrief 가 든 파일은 없었다 (마켓플레이스 설치의 기록부 파일 이름은 본 적이 없으므로, 이것으로 기록부가 생기지 않았다고 말할 수는 없다). 설치한 뒤에 새로 띄운 세션은 여전히 확인하지 않았다. 이에 맞춰 고친 문장: 저장될 줄 바꾸기와 task-notification 막기 (`src/shield/guards.ts` 의 `textHitsRefuter`) 는 검토자 id 말고 그 앞부분도 보는데 SECURITY.md 는 id 만 적고 있어서, 그 두 문장과 "지어낸 기록이 줄을 가리게 하지 못한다" 의 이유 문장에 그 앞부분을 더했다 (코드는 그대로다). 그 글이 든 파일 (`docs/DESIGN.md`, `src/` 의 3개, `tests/` 의 5개) 에서 읽은 것이 플러그인을 불러온 세션의 메인 대화에 정해진 한 줄로 돌아올 수 있다는 것을 README 두 언어의 개발용 절에 적었다 (저장될 줄 하나를 통째로 보므로, 그 글이 없는 부분만 읽은 결과가 혼자 든 줄은 그대로 오고, 하위 에이전트의 줄은 건드리지 않는다). README 두 언어의 "열려 있던 세션이 설치를 받아들이는지", "설치한 사본의 한국어", "설치한 사본으로 세션 돌리기" 문장과 SECURITY.md 의 `installPath` 문장을 본 만큼만 고쳤다. ④ README 의 `/plugin install agent-debrief --marketplace …` 줄: Claude Code 의 변경 기록 (GitHub 의 `CHANGELOG.md`) 은 `/plugin install <plugin> --marketplace <source>` 를 2.1.275 에 (어느 화면인지는 적지 않음), `claude plugin install` 의 `--marketplace` 를 2.1.292 에 넣었다고 적고, 2.1.353 에는 `[VSCode]` 를 달아 같은 형식을 적는다. 앞의 둘은 이 플러그인이 요구하는 2.1.318 보다 앞이라 설치 줄은 그대로 뒀고, README 두 언어의 맨 위 설치 문단이 "세션의 입력창" 이라고만 적던 것을 설치 절과 같이 "터미널 세션의 입력창" 으로 고쳤다 (VS Code 는 2.1.353 이라 2.1.318 로는 모자란다). ⑤ 저장소에 연결된 Projects: 사용자가 gh 토큰에 `read:project` 를 더한 뒤 GraphQL 로 조직 `agent-debrief` 와 이 저장소의 `projectsV2` 를 읽었다. 둘 다 0개. ⑥ Dependabot 이 2026-12-07 에 연 PR 1번 (`actions/setup-node` v7.1.0 → v7.2.0, 그 `ci` 실행은 통과): PR 이 적은 SHA 8fccf15 는 `gh api repos/actions/setup-node/git/ref/tags/v7.2.0` 이 주는 SHA 와 같고 `object.type` 은 `commit` 이다. 병합하지 않고 같은 변경을 관리자의 커밋으로 넣었다 (워크플로 파일 둘이 PR 의 것과 글자까지 같다). 병합하면 봇의 커밋이 `main` 에 들어가 봇이 저장소의 기여자로 보일 것이라고 보았기 때문이다 (확인하지는 않았다. 2026-11-24 의 "이력 다시 쓰기" 와 같은 이유. 어떻게 할지는 이날 사용자가 맡겼다). PR 은 이 기록을 올린 뒤 닫고 그 브랜치를 지운다 (실제로는 올리자 Dependabot 이 스스로 닫고 지웠다, 아래 "공개" 줄). 닫힌 PR 과 `refs/pull/1` 의 봇 커밋은 GitHub 에 남으므로 마지막 검사 (아래 "남은 것") 가 본다. 앞으로 오는 Dependabot PR 을 같은 방식으로 할지는 정하지 않았다.
- 남은 것, 공개로 바꾸기 전 (공개 전에 적어 둔 절차이고 이제 남은 일이 아니다. 사람이 파일 전부 읽기는 하지 않았고, 마지막 검사는 2026-12-24~25 에 했다. 결과는 아래 "공개" 줄): 사람이 파일 전부 읽기. 저장소에 연결된 Projects 는 2026-12-24 에 봤고 (위 "공개 전 손질" 줄의 ⑤, 0개) 마지막 검사의 ③ 에서 다시 본다. 공개로 바꾸기 바로 전에, 이 기록을 넣은 커밋 말고 더 없더라도 다음을 하기. ① GitHub 에 올린 커밋 가운데 47b384c 에서 닿지 않는 모든 커밋 (이 기록을 넣은 커밋, 병합 커밋, Dependabot 같은 봇의 커밋, `refs/pull/*` 의 커밋 포함. GitHub 의 브랜치와 `refs/pull/*` 를 먼저 받고, 브랜치를 지우거나 강제로 올려 참조에서 빠진 커밋은 저장소의 Activity 에서 찾음) 과 작업 폴더에 위 "공개 전 검사 다시" 줄과 같은 검사: 변경에 gitleaks, 파일 내용과 메시지에 개인 문자열 (호스트 이름·사설 IP 포함) 과 UUID 검색 (UUID 는 실제 세션 기록 이름과 비교), 작성자·커미터의 이름·메일과 `Co-Authored-By:` 줄 확인, `assets/demo.gif` 가 바뀌었으면 주석·XMP·확장 블록 확인과 장면을 모두 보고 보이는 경로 확인. ② 2026-12-03 검사 뒤에 생긴 Actions 실행 (이 기록을 올려 도는 `ci` 실행, 매주 월요일의 `latest` 예약 실행, Dependabot 실행) 의 로그에 개인 문자열과 실제 세션 ID 검색. ③ GitHub 쪽은 2026-12-03 뒤에 바뀐 것만이 아니라 그때의 전체 상태를 보기: 브랜치 (GitHub 에만 있는 것 포함)·PR·이슈·커밋 댓글·릴리스·태그·산출물·환경과 배포·패키지·라벨·마일스톤·규칙 세트·Projects 와 위키·Discussions·Pages·설명·주제어·홈페이지·소셜 미리보기 이미지 (환경부터 규칙 세트까지와 커밋 댓글·소셜 미리보기 이미지는 아직 한 번도 보지 않았다). 이 검사가 공개로 바꾸기 전 마지막 일이다: 그 뒤로는 공개로 바꿀 때까지 아무것도 올리지 않고 (검사 결과는 바꾼 뒤에 기록한다, 아래 "같은 단계" 의 ④), 그 사이에 예약 실행이나 봇이 무엇을 만들면 그것까지 본 뒤에 바꾼다. 어느 검사에서든 무엇이 나오면, 그것이 GitHub 에서 (참조에서 빠진 커밋과 Actions 로그까지) 사라질 때까지 공개로 바꾸지 않는다. 이력을 다시 쓰면 위 "공개 전 검사 다시" 줄의 검사를 모든 참조의 기록 전체에 처음부터 다시 하고, 다시 쓰기 전에 GitHub 에 올렸던 커밋도 (이력에서 빠져도 GitHub 이 해시로 보여 줄 수 있으므로) 다시 쓰기 전에 같은 검사를 한다.
- 남은 것, 공개로 바꾸는 것과 같은 단계 (바꾼 바로 뒤. ①~③ 은 2026-12-25 에 했고 결과는 아래 "공개" 줄. ④ 에서 올린 뒤에 찾는 것은 그 줄에 없다): ① SECURITY.md 가 안내하는 비공개 취약점 신고를 켜고 Security 탭에 "Report a vulnerability" 가 보이는지 확인한다 (비공개 저장소에서는 그 설정을 읽을 수 없었다, 404. 켜기 전에는 SECURITY.md 가 가리키는 신고 길이 없다). ② secret scanning 과 push protection 을 켜고 저장소 설정에서 켜졌는지 확인한 뒤, GitHub 의 첫 검사가 끝나면 Security 탭의 알림을 읽는다. ③ Security problem 링크가 비공개 신고 양식을 여는지, 필수 칸을 비우면 제출이 막히는지 확인한다 (GitHub 문서: 필수 칸은 공개 저장소에서만 강제된다). ④ 마지막 검사의 결과를 이 문서에 적은 커밋은 ② 를 마친 뒤 (둘을 켜고 알림을 읽은 뒤) 에, 그 커밋에 그 검사와 같은 검사를 해서 아무것도 나오지 않을 때만 올리고, 그 푸시가 부른 Actions 실행과 공개로 바꾼 뒤 예약 실행이나 봇이 만든 것 (실행 로그, 브랜치, PR) 에서 같은 개인 문자열과 실제 세션 ID 를 찾는다. 이 넷 가운데 하나라도 안 되거나 무엇이 나오면 (알림 포함) 바로 비공개로 되돌린다 (사용자가 정함: ① 이 안 될 때는 2026-12-03, 넷 모두는 2026-12-25. 위 "공개 전 결정"). 그다음 (알림이 가리킨 항목을 어떻게 할지, 같은 원인으로 또 막힐 때 어떻게 할지) 은 사용자가 정한다. 비공개로 되돌렸으면 그 이유를 이 문서에 적고, 다시 공개로 바꾸기 전에 마지막 검사부터 다시 한다. 공개 저장소에서 SSH 키가 없는 사람의 설치는 이 줄을 쓸 때 확인하지 않았다 (2026-12-25 에 SSH 를 막고 확인함, 아래 "공개" 줄).
- 공개 (2026-12-25, 사용자가 그날 공개하라고 함. 시각은 UTC): 저장소를 공개로 바꿨다 (04:12, `gh repo edit --visibility public`). 그 앞뒤로 한 것. **사람이 파일 전부 읽기는 하지 않았다**: 읽을지 건너뛸지 물었고 사용자는 빨리 공개하라고 답했다. **마지막 검사** (cc6d5eb 를 올린 뒤인 2026-12-24 16:27 부터, 아무것도 나오지 않음): ① GitHub 의 브랜치와 `refs/pull/*` 를 받아 47b384c 에서 닿지 않는 커밋 셋 (cc6d5eb, 434bec1, Dependabot 의 a720e0c = `refs/pull/1/head`) 의 변경과 메시지에 gitleaks 0건, 개인 문자열 0건 (GitHub 계정 이름 말고는 없음), UUID 0개, 사설 IP 0건, `Co-Authored-By:` 줄 0. 작성자·커미터는 앞의 둘이 저장소 설정의 noreply 주소, a720e0c 가 `dependabot[bot]` 의 noreply 주소와 GitHub (noreply@github.com) 이고 그 메시지에 Dependabot 의 `Signed-off-by:` 줄이 있다. 작업 폴더에 gitleaks 0건. `assets/demo.gif` 는 47b384c 뒤로 바뀌지 않았다. ② 2026-12-03 부터의 Actions 실행 11개 (`ci` 4, `latest` 3, Dependabot 4. cc6d5eb 를 올려 돈 `ci` 와 그 뒤의 Dependabot 실행 포함. 2026-12-03 에 47b384c 를 올려 돈 `ci` 하나는 위 "공개 전 검사 다시" 줄의 14개에도 들어 있어, 전체 실행은 24개다) 의 로그에 개인 문자열 0건, 사설 IP 0건, UUID 88개 가운데 실제 세션 기록 이름과 같은 것 0개, 홈 경로는 러너의 것뿐. ③ 그때의 GitHub 상태: 브랜치는 `main` 하나, 그 밖의 참조는 `refs/pull/1/head`. PR 1 은 병합되지 않고 닫혀 있었다. 위 "공개 전 손질" 줄의 ⑥ 은 이 PR 을 닫고 브랜치를 지운다고 적었지만, cc6d5eb 를 올리자 Dependabot 이 스스로 닫고 (댓글 하나: 이미 최신이라 필요 없다는 글) 브랜치를 지웠다. 이슈 0, 커밋 댓글 0, PR 검토 댓글 0, 릴리스 0, 태그 0, 산출물 0, 캐시 0, 환경 0, 배포 0, 마일스톤 0, 웹훅 0, 배포 키 0, Actions 비밀값 0 과 변수 0, 협업자는 관리자 계정 하나, Projects 는 조직과 저장소 모두 0, 위키·Discussions·Pages 꺼짐, 설명은 plugin.json 과 같음, 주제어·홈페이지·직접 올린 소셜 미리보기 이미지 없음. 라벨은 12개 (`dependencies`, `github_actions` 포함). Activity 에는 2026-11-24 의 강제 푸시 (위 "이력 다시 쓰기") 와 Dependabot 브랜치의 생성·삭제가 있었다. **읽지 못한 것**: 규칙 세트 (비공개 저장소에서 403. 공개 뒤에 읽음: 0개), 조직의 패키지 (토큰에 그 권한이 없음, 읽지 않음). 공개로 바꾸기 바로 전 (04:11) 에 다시 봤을 때 실행 수 (24), 참조, PR·이슈·댓글 수가 그대로였다. **바꾼 바로 뒤의 네 단계**: ① 비공개 취약점 신고를 API 로 켰고 (`private-vulnerability-reporting` 이 enabled), 로그인하지 않고 받은 Security 탭에 "Report a vulnerability" 와 `security/advisories/new` 링크가 있었다. ② secret scanning 과 push protection 을 API 로 켰고 저장소 설정을 다시 읽어 둘 다 enabled 였다. 알림은 API 로 0개 (04:16, 04:20), Security 탭의 Secret scanning 화면은 "No secrets found" (열림 0, 닫힘 0) 였다. 첫 검사가 끝났는지를 따로 알려 주는 것은 찾지 못했다 (scan-history API 는 404). ③ 이슈 고르는 화면의 Security problem 링크는 `security/advisories/new` 를 가리키고, 관리자 계정으로 열면 권고 초안 양식이 열린다 (바깥 사람에게 보이는 신고 양식은 보지 못했다). Platform report 양식은 필수 칸을 비운 채 Create 를 누르자 "Field can not be empty" 와 "A required checkbox is missing" 을 보이며 만들어지지 않았다 (이슈 0개 그대로). ④ 이 기록을 넣은 커밋은 ② 뒤에, 그 커밋에 마지막 검사의 ① 과 같은 검사를 해서 아무것도 나오지 않을 때만 올린다 (이 줄이 GitHub 에 있으면 그렇게 올린 것이다). 그 푸시가 부른 Actions 실행과 공개 뒤에 예약 실행이나 봇이 만든 것은 올린 뒤에 찾으므로 이 줄에는 없다 (무엇이 나오면 비공개로 되돌리고 그 이유를 여기 적는다). **같은 날 더 한 것**: 받아서 바로 쓰는 길을 별이 많은 Claude Code 플러그인 저장소 12개와 견줬다 (GitHub API 로 README 와 저장소 정보를 읽음: 10개가 README 에 마켓플레이스 추가와 설치 두 줄을 두고, 8개가 주제어 `claude-code-plugin` 을 달았고, 7개에 릴리스가 있었다). 주제어 여섯 (`claude-code`, `claude-code-plugin`, `claude`, `ai-agents`, `multi-agent`, `subagents`) 을 달았다. 이와 따로 README 두 언어의 맨 위 설치 줄 아래에 설치 뒤 처음 칠 명령 셋을 넣었다. 릴리스 태그는 만들지 않았다 (정하지 않음). SSH 키가 없는 사람의 설치: Claude Code 2.1.358, Windows, 빈 설정 폴더, SSH 를 막고 (`GIT_SSH_COMMAND=false`) `claude plugin install agent-debrief --marketplace agent-debrief/agent-debrief` 를 치자 SSH 로 받기가 실패하고 HTTPS 로 다시 받아 user 범위로 설치됐다 (`gitCommitSha` cc6d5eb, 마켓플레이스 사본의 원격 주소는 `https://`). `--config` 를 주지 않아 정하지 않은 설정이 하나 있다는 안내가 나왔다. 그 설치로 세션을 띄워 보지는 않았다. **아직 하지 않은 것**: 릴리스 태그, macOS·Linux 의 실제 세션, 설치한 뒤에 띄운 세션, `/plugin` 화면, 조직의 패키지 읽기.
