# AGENTS.md

Rules for any AI agent (or person) working in this repository. `CLAUDE.md` only imports this file.

## What this is

`agent-debrief` is a Claude Code plugin (mod format: `.claude-plugin/plugin.json`, `hooks/hooks.json`,
`hooks/register.tsx`). It records the messages local Claude Code sessions send each other, and, when
you ask, has a read-only refuter check an answer against the answering project's own files, and shows the result
as a brief that sorts the answer's claims into confirmed / needs checking / dismissed, and a map of who asked whom.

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
Code review round 6 passed both the security and the functional review; DESIGN.md was then at round 27 (the later rounds follow below).
README (en/ko), the CI workflow (then a Windows runner only, actions pinned by SHA) and `tests/eval/run.mjs` with its
fixture were written on 2026-11-09 and reviewed (the README/CI review passed in its round 2; no CI workflow had run then). The evaluation ran on
2026-11-10..11 with Claude Code 2.1.318: conditions 15 and 16 passed (3 runs each; the script passed its fifth
review round; trials and results in `docs/gates.md` "평가 시험 실측"). `tests/g9/build.mjs` builds the three
test copies for gate G9. Gate G9 ran on 2026-11-13 with 2.1.318 (five runs; all three send-blocking layers hold;
no design change; results in `docs/gates.md` "G9 결과"). The human check (condition 17) ran on 2026-11-16 and
found that the map drew a SendMessage reply a second time as a request; fixed in `src/brief/views.ts` (DESIGN.md
round 28, `tests/map.test.ts`, 253 tests). The person confirmed condition 17 the same day. Claude Code 2.1.325 was re-verified on 2026-11-16
(tests, tsc, evaluation, G9, junctions; three fixes from the type diff; DESIGN.md round 29; 257 tests;
G1–G5, G6 (a), G6 (c) beyond Read, G7 and the rest of G8 not re-run on 2.1.325) and added to
`VERIFIED_VERSIONS`. On 2026-11-18 `CLAUDE_CODE_PLUGIN_DIRS` was checked in live sessions; on 2026-11-20 the
person decided to fix the §8 resend question (sends reported not delivered link last; DESIGN.md round 30).
On 2026-11-20 the shown text became English by default with a `language` option (`ko` for Korean;
DESIGN.md round 31, `src/i18n.ts`), as the first step toward wide use, and the panes were made
easier to read: groups, one card per result, times, session tags, theme colours, an empty-state guide and a
count-only "answers to review" notification (round 32, `tests/panes.test.ts`). On 2026-11-21 both panes were
seen in a live session (round 33): they draw as meant, except that ⏸ covered the next cell, so it became ✗ (299 tests).
The same day the panes were fitted to about 45 columns, the width a default terminal window gives them (round 34:
one time per line, values on their own lines, long fixed texts cut in the tables; 303 tests).
Then sessions were named by their message name (the one ListAgents lists and SendMessage takes, read from the
engine's envelope), each row and card shows the first request on one line, and the status line keeps the count of
answers to review (round 35, `src/brief/names.ts`, `src/brief/status.ts`, `tests/names.test.ts`; 353 tests).
Round 36 (2026-11-22): a Claude Code release at or above 2.1.318 runs with a once-per-session note when it is not in
`VERIFIED_VERSIONS`; older and development builds still need `run anyway`; `.github/workflows/latest.yml` runs
the checks weekly on the newest release (first run by hand on 2026-11-23); the guard also refuses a path with a link on the way, asked without resolving, so
it does not rest on Claude Code resolving junctions alone (the target and the folders above it are asked when a review
starts; paths of more than 64 parts below the target are refused); the status line no longer repeats the plugin name (394 tests).
Tests pass on Linux too (2026-11-22, WSL, 2.1.325 and 2.1.330): the test world drops the folder the Linux test kit puts
before synthetic drive paths, `tests/posix.test.ts` adds Linux-path guard cases, and CI covers Windows, Linux and
macOS (first run 2026-11-23) (401 tests).
`.claude-plugin/marketplace.json` and the README install lines were added on 2026-11-23. The same day the private
repository github.com/agent-debrief/agent-debrief was created and `main` pushed; the install from GitHub (with
`--config language=ko`) worked in a clean config (2.1.330, Windows; the private repository, cloned over SSH) and the installed
copy matches the commit pushed then (e495f39; 7c1d1a1 since the 2026-11-24 history rewrite, STRUCTURE.md "공개 절차").
CI ran on Windows, Linux and macOS: 401 tests passed on each with 2.1.325 (`ci.yml`) and 2.1.330 (`latest.yml`, run by
hand); `scripts/check-plugin.mjs` now accepts a test run only when the kit exits 0, every test that ran passed and as many files
ran as tests/ holds (counts, not names), and prints the counts. Not
checked then: the `/plugin` screens, a session running the installed copy (for what was seen of one on 2026-12-24, see below), and an install with no SSH key for GitHub.
The README demo is in (`assets/demo.gif`, recorded 2026-11-23 on 2.1.330; STRUCTURE.md "공개 절차").
On 2026-11-24 the run line under the brief's heading became a warning only when a run started none or did not start one of its ▶ rows (round 41; 405 tests).
On 2026-12-24, with Claude Code 2.1.358 on Windows, the check script passed (405 tests; the gates and the evaluation were not re-run), the shell install
from GitHub worked again, and these changed before the switch to public (STRUCTURE.md "공개 절차", "공개 전 손질"; DESIGN.md round 46): the READMEs explain the warning the
install prints about the `tool.check` hook and say "terminal session" at the first install lines; SECURITY.md and the READMEs say that a stored line carrying the fixed
beginning of the description the plugin gives a refuter is replaced too, so in a session with the plugin loaded what the main conversation reads from nine of
this repository's files can come back as the plugin's one fixed line (seen in a session that was open during the install; a session started after an install is still not checked); and
`actions/setup-node` went to v7.2.0 in a maintainer commit in place of merging the Dependabot pull request.
Next: the steps listed under "남은 것" in STRUCTURE.md "공개 절차" (the maintainer decided on 2026-12-03 that the
recorded checks stand in for scan_secrets, that SECURITY.md gets no second private contact, that secret scanning and push protection are turned on right after the switch, and that the repository goes back to private if private vulnerability reporting cannot be turned on; on 2026-12-25 the maintainer confirmed the four steps right after the switch and the same rule for any of them failing or finding something, STRUCTURE.md
"공개 전 결정"): before switching to public, a person reads every file, the Projects linked to the repository are read again in the last check (the 2026-12-03 re-run of the recorded checks up to
47b384c could not read them; on 2026-12-24 there were none, STRUCTURE.md "공개 절차"); right before the switch, even if nothing follows the record's commit, the
same checks run over the changes, messages, authors and committers of every commit GitHub has that 47b384c does not
reach (the record's commit, merge commits, bot commits, `refs/pull/*` and commits a deleted or force-pushed branch
left behind included), over the Actions runs since 2026-12-03 (pushing the record starts a `ci` run; `latest` and
Dependabot run on schedules), and over everything GitHub holds in its state at that moment, not only what changed;
that check is the last step before the switch: nothing is pushed between it and the switch (its result is recorded
after the switch, see below), and anything a schedule or bot creates meanwhile is checked too; if any check finds something, the switch waits
until it is gone from GitHub, dropped commits and Actions logs included; if history is rewritten, the
checks run over the whole history of every ref again, and over the pushed commits the rewrite would drop before it
drops them; at the same step, right after the switch: (1) private vulnerability reporting
is turned on and "Report a vulnerability" shows on the Security tab (SECURITY.md and the issue chooser's security link
point to it; the form points to SECURITY.md); (2) secret scanning and push protection are turned on, confirmed in the
settings, and their alerts on the Security tab read once the first scan is done;
(3) the security link and the form's required fields are checked; (4) the commit recording the last check is pushed
only after (2) is done and the same checks find nothing in it, and the log of the run its push starts, and whatever a schedule or bot created after the switch, are searched;
if any of these fails or finds something (an alert included), the repository
goes back to private at once, the maintainer decides what follows, the reason is recorded, and the last check runs
again before the next switch.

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

- Commit or push only when the maintainer asks. Never force push. The one exception, the maintainer's decision on
  2026-11-24: the history was rewritten once to drop the co-author line and force-pushed to `main` (STRUCTURE.md "공개 절차").
- Commit messages carry no `Co-Authored-By` line, so AI tools are not listed as contributors (the maintainer's decision, 2026-11-24).
- Publishing needs the maintainer's explicit go. The private repository exists (2026-11-23); before switching it to
  public, do the steps `docs/STRUCTURE.md` "공개 절차" lists under "남은 것" for before switching; the steps it lists
  for the same step (turning on private vulnerability reporting and secret scanning with push protection, reading the
  alerts, checking the security link and required fields, pushing the checked record of the last check and searching
  its run's log, and going back to private if any of them fails or finds something) come right after the switch.
