# AGENTS.md

Rules for any AI agent (or person) working in this repository. `CLAUDE.md` only imports this file.

## What this is

`agent-debrief` is a Claude Code plugin (mod format: `.claude-plugin/plugin.json`, `hooks/hooks.json`,
`hooks/register.tsx`). It records the messages local Claude Code sessions send each other, has a
read-only refuter check the answers against the answering project's own files, and shows the result
as a three-column brief and a map.

## Where things are decided

- `docs/DESIGN.md` is the design and the **only** source of completion conditions (§7).
  Change the design there first, then the code.
- `docs/STRUCTURE.md` is the planned folder layout and maps each promise in `SECURITY.md` to a
  §7 condition. Keep the three documents consistent in the same change.
- `docs/gates.md` records the runtime gates G1–G9 and the evaluation trials. Main implementation starts only after them.

## Current stage

Gates G1–G8 were run on 2026-11-04..07 (results in `docs/gates.md`). The design passed twelve rounds
of independent review (round 12 passed both), and the code is implemented (2026-11-07):
`hooks/register.tsx` wires `src/`, 232 automated tests under `tests/`, and `node scripts/check-plugin.mjs`
checks §7 conditions 1–2 (validate allow-list, source rules, tests, the ACCEPT_SDK_ORIGIN copy, tsc).
Code review round 6 passed both the security and the functional review; DESIGN.md is at round 27.
README (en/ko), the CI workflow (Windows runner, actions pinned by SHA) and `tests/eval/run.mjs` with its
fixture were written on 2026-11-09 and reviewed (README/CI passed round 2). The evaluation ran on
2026-11-10..11 with Claude Code 2.1.318: conditions 15 and 16 passed (3 runs each; the script passed its fifth
review round; trials and results in `docs/gates.md` "평가 시험 실측"). `tests/g9/build.mjs` builds the three
test copies for gate G9. Gate G9 ran on 2026-11-13 with 2.1.318 (five runs; all three send-blocking layers hold;
no design change; results in `docs/gates.md` "G9 결과"). The human check (condition 17) ran on 2026-11-16 and
found that the map drew a SendMessage reply a second time as a request; fixed in `src/brief/views.ts` (DESIGN.md
round 28, `tests/map.test.ts`, 253 tests). Next: the person confirms condition 17 on the fixed map.

## How to work here

- Plan step by step and report each step's result before moving on.
- Review loop: after a design or code change, give an independent read-only reviewer only the
  artifact plus the §7 conditions (never the author's reasoning). Verify every finding against the
  Claude Code type file or official docs before accepting or rejecting it, and say which.
- Cite API facts by the type file the plugin-authoring skill writes (`claude-code.d.ts`) or the
  official docs. Mark anything not verified as unverified.

## Security and privacy (public repository)

- Never commit: real session transcripts or ledger exports, personal absolute paths, personal
  email addresses, keys or tokens. Test data is synthetic only.
- Commit author email is the GitHub noreply address set in this clone's local git config.
- `.githooks/pre-commit` runs gitleaks; enable with `git config core.hooksPath .githooks`.
- No runtime dependencies, no `package.json`. The plugin makes no network or process calls of its own
  (allowlist in DESIGN.md §7 condition 2).

## Git

- Commit or push only when the maintainer asks. Never force push.
- Publishing (creating the GitHub repository, switching it to public) follows the order in
  `docs/STRUCTURE.md` "공개 절차" and needs the maintainer's explicit go.
