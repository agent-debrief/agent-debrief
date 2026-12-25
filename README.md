# agent-debrief

[한국어](README.ko.md)

A Claude Code plugin for people who run several Claude Code sessions at once and let them send
each other work with `SendMessage`.

It records what the sessions ask each other and what comes back. When you ask, a **read-only
refuter** checks an answer against the answering project's own files, inside that project's
folder only. The result is a brief that sorts the answer's claims into **confirmed / needs checking /
dismissed**, and a map of who asked whom, when the answer came and what the review found.

> **Status: v0.1, not released.** The gates on real sessions, the evaluation with a real model
> and a person's check with two sessions are done ([`docs/gates.md`](docs/gates.md)). The
> plugin's own words are in English; Korean is an option (see [Language](#language)).

![A Claude Code window: /debrief lists two answers to review, /debrief run reviews them, the results panel shows claims confirmed or dismissed with a file and line, and /debrief map shows who asked whom.](assets/demo.gif)

<details>
<summary>How the demo was made (made-up projects, requests and answers; real refuter runs in one recording, not an evaluation) and what the ⚠ and the yellow notices mean</summary>

Windows, Claude Code 2.1.330, auto mode, 2026-11-23; the plugin loaded from a
copy of this repository by `--plugin-dir`; the screen in English, the plugin's default; the author's usual Claude Code settings, so other
plugins and hooks may have been loaded; MCP servers were not loaded (`--strict-mcp-config`). No answering
session took part: the three projects are small made-up folders, and a script wrote made-up requests
and answers into the ledger. The numbered line under each step was added for this README, and the
banner line with the model and the plan is hidden in every frame.

- **Step 1:** Claude Code draws the ⚠ and the plugin name before the status line under the prompt (seen
  on 2.1.330); it is not a warning from the plugin. The "2 agents" count in the footer is Claude
  Code's and was not looked into.
- **Step 2:** the first `/debrief run` came more than 10 minutes after the panel showed the rows, so the
  plugin showed them again and asked for the command again, and it was typed a second time. 2.1.330 is not on the plugin's list of
  checked versions (only some checks were repeated on it, `docs/gates.md`), so `/debrief run` says
  so once (see [Requirements](#requirements)); this recording did not check the guards (the path guard refused one refuter search for its pattern, not
  shown on screen; the call itself was not recorded). The yellow
  line under the panel's heading counts the reviews that started (2) and those refused or over the
  limit (0); since this recording it is yellow only when a run started none or did not start one of its ▶ rows, and in the body colour otherwise.
- **Step 3:** two real refuter runs in one recording, not a gate or part of the evaluation in
  `docs/gates.md`; all 8 verdicts match the true and false facts planted in the projects (4 true,
  4 false). The panel's edge cuts off the rest of the results (the reason for tiny-gate's first
  dismissed claim, its last two verdicts and the closing line). Each yellow "Prompt dropped by a
  hook" line is the plugin's hook dropping a refuter's hand-off to the conversation, as
  [SECURITY.md](SECURITY.md) describes. The pop-up at the top, left of the panel, gives one review's counts as it
  finished.
- **Step 4:** batch-job was asked but has not answered, so it appears only on the map; its yellow "no answer
  yet" is not an error.

</details>

Install from a shell (checked with `--config language=ko` on 2.1.330, Windows) or at the prompt of a
Claude Code terminal session (not checked yet). It needs Claude Code 2.1.318 or later (see [Requirements](#requirements)), and the plugin must
be loaded in every session that takes part; [Install](#install) has the details and what else is not checked yet.

```sh
claude plugin install agent-debrief --marketplace agent-debrief/agent-debrief
```

```
/plugin install agent-debrief --marketplace agent-debrief/agent-debrief
```

Restart the sessions that were already open. Then, once one session has asked another with
`SendMessage` and the answer has come back, type in the session that asked ([Use](#use) has every command):

```
/debrief        lists the answers you can review
/debrief run    has a refuter check the ones marked ▶
/debrief map    shows who asked whom
```

## What it does

| Without it | With it |
|---|---|
| An answer from another session lands in your conversation, mixed with everything else. | Each request and its answer are kept together in a local ledger. |
| You type "review and cross-check this" every time. | `/debrief run` starts a refuter that tries to disprove each claim from the answering project's files. |
| The agent list is a list of names. | `/debrief map` draws arrows: who asked whom, when the answer came, what the review found. |

It adds no new channel. Sessions talk through Claude Code's own `SendMessage` and `ListAgents`,
and the refuter is an ordinary Claude Code subagent.

## Requirements

- Claude Code **2.1.318** or later, a release build. The runtime gates were run on 2.1.318; on
  2.1.325 the evaluation, the end-to-end gate and the link checks were run again, and the rest was
  not (`docs/gates.md`). On a later release not checked yet, `/debrief run` works and says once
  per session that the version was not checked: the plugin's guards rely on how the checked
  versions behaved, so if that version changed it, the refuter's report could reach the
  conversation or the refuter could read outside the target folder. (A second check that does
  not rely on Claude Code resolving Windows junctions refuses the target folder and every read
  with a link anywhere on the way, so a link inside the answering project, such as pnpm's
  `node_modules`, cannot be read either.) A
  weekly CI run (scheduled for Mondays; first run by hand on 2026-11-23) checks the hook names and runs the plugin's own tests on
  the newest release; it runs no live session. On a release older than 2.1.318, a development build, or a version the
  plugin cannot read as a plain release number, `/debrief run` stops and asks you to type
  `/debrief run anyway`.
- Live checks only on Windows: the gates, the evaluation and the human check (`docs/gates.md`;
  the records for G1, G9, the human check and the plugin-folder check name Windows 11). The
  repository's tests pass on Windows and on Linux (WSL Ubuntu 22.04, Claude Code 2.1.325 and
  2.1.330), including path-guard cases with Linux paths. CI runs them on Windows, Linux
  and macOS (since 2026-11-23; once the check script counted the tests, 401 passed on each, with
  Claude Code 2.1.325 and 2.1.330). No real session
  was checked on Linux or macOS. If you try it there, the [**Platform report** issue form](https://github.com/agent-debrief/agent-debrief/issues/new?template=platform-report.yml)
  asks what worked and what did not; a security problem goes to SECURITY.md instead. Claude Code's plugin documentation says some native macOS
  and Linux builds have no Grep or Glob; there the refuter reviews with Read only
  (`docs/DESIGN.md` §③, not checked).
- The plugin must be loaded in **every** session that takes part, the one that asks and the one
  that answers. A session without it records nothing.

## Install

If you loaded agent-debrief from a clone before, stop that first (see
[Load it one way only](#load-it-one-way-only)). Then, from a shell, here with Korean chosen at once
(`en` is the default):

```sh
claude plugin install agent-debrief --marketplace agent-debrief/agent-debrief --config language=ko
```

It installs in the user scope unless you pass `--scope` (`claude plugin install --help` on
2.1.330), which is meant for every session you start afterwards; a session started after the install,
running the installed copy, was not checked yet. Both the asking and the answering session need it.

The shell install ends with a warning that `A hook may approve or rewrite every tool call before
you're asked` and that Claude Code `Couldn't check what this hook does` (seen on 2.1.358, Windows;
`claude plugin details agent-debrief@agent-debrief` names the hook, `tool.check`). The warning
says what a hook at that place could do, not what this one does. At that hook the plugin hands a
call of your main conversation on as it is, to whatever checks it next, and the one prompt it turns
into an allow is a refuter's `Read`, `Grep` or `Glob` inside the folder it reviews, under the
conditions [SECURITY.md](SECURITY.md) lists ("It answers one kind of permission prompt for you");
if the hook itself fails, the call is refused, not allowed. It also refuses a refuter's call
that fails its guard (the path, the tool or an input field), and any call of a refuter that has ended or of a subagent it cannot
place. The code is `refuterToolCheck` in
`src/verify/refuter-call.ts` and `src/verify/permit.ts`.

Or at the prompt of a Claude Code terminal session (not checked yet):

```
/plugin install agent-debrief --marketplace agent-debrief/agent-debrief
```

What its screens ask was not checked. If one asks for a scope, pick **user** for the same reason;
if none asks for the `language` option, set it in `/config` (not checked for this install; see
[Language](#language)).

Either way, `claude plugin list` then shows `agent-debrief@agent-debrief` with its scope; if the
scope is not `user`, uninstall it from that scope (`--scope`) and use the shell install. Restart
every session that was already open, the one where you typed `/plugin` included (on 2.1.358 a session
that was open during the install applied the installed copy's replacing of stored lines, see
[Run from a clone](#run-from-a-clone-development); whether an open session picks up the rest,
recording included, was not checked).

There is no release tag yet.
Checked so far (Claude Code 2.1.330, Windows): the shell install above with `--config language=ko`,
from GitHub (the repository was private then; it was cloned over SSH) and from a local copy, and the uninstall from a local copy; also from a local copy, an install with `--scope project` that
`claude plugin list` showed with its scope and `uninstall --scope project` removed. On 2.1.358 (Windows, 2026-12-24) the shell install
from GitHub with `--config language=ko` worked again, this time in a configuration folder already in use. On 2026-12-25, after the repository became public, the shell
install without `--config` worked on 2.1.358 (Windows) in an empty configuration folder with SSH blocked: the clone over SSH failed, Claude Code
tried again over HTTPS and installed the plugin, and said one option was not set yet (the plugin has one, the language). Not checked yet: the `/plugin` screens and a session
started with the installed copy.

To remove it: `claude plugin uninstall agent-debrief@agent-debrief`.

### Load it one way only

Every session that takes part loads the plugin the same way, and each session loads it once:

- Before installing from the marketplace, stop loading a clone: take it out of
  `CLAUDE_CODE_PLUGIN_DIRS` and stop passing `--plugin-dir`. Then close every session that
  loaded the clone, and run the install from a shell (or a session) started without it.
- Before running from a clone, uninstall the marketplace copy
  (`claude plugin uninstall agent-debrief@agent-debrief`), then close every session that ran it.

Why: [`docs/gates.md`](docs/gates.md) (G9) notes that with another agent-debrief loaded beside
it, the blocking happens in that other copy; both copies there were loaded from folders, and a
marketplace copy beside a folder copy was not checked. The ledger files seen so far are named
after how the plugin was loaded (`agent-debrief_inline-<hash>.json` for `--plugin-dir`, from
whichever folder; Claude Code's plugin reference says `CLAUDE_CODE_PLUGIN_DIRS` loads a folder the
same way, not checked for the ledger file), so
sessions that load it different ways most likely keep separate ledgers, and their requests and
answers do not pair up (inferred from those file names; a marketplace install's file was not
seen).

### Run from a clone (development)

Uninstall the marketplace copy first (above).

```sh
git clone https://github.com/agent-debrief/agent-debrief
claude --plugin-dir ./agent-debrief
```

To load the clone in every session without the flag, name the folder (an absolute path) in
`CLAUDE_CODE_PLUGIN_DIRS`, either in your shell or in the `env` block of
`~/.claude/settings.json`.

In a session with the plugin loaded, what Claude reads from some of this repository's own files
can come back to the main conversation as the plugin's one fixed line: a line about to be stored
there is replaced when it carries the fixed beginning of the description the plugin gives a
refuter when it starts one ([SECURITY.md](SECURITY.md)), and `docs/DESIGN.md`, three files under
`src/` and five under `tests/` contain that text. Seen on 2.1.358, Windows, in a session that was
already open when the plugin was installed and had no clone loaded: a `Read` of one of those files
and the output of a shell `grep` that printed that text each came back as that line. Read those
files in a session without the plugin.

## Language

The panels, the command replies and the notices are in English. For Korean, set agent-debrief's
`language` option to `ko` in `/config`; a change reloads the plugin (checked on Claude Code 2.1.325
with the plugin loaded from a folder). For the marketplace install, this was checked:
`--config language=ko` at install time stores the value, and on 2.1.358 the one fixed line the
installed copy puts in place of a stored line came out in Korean. Its panels, replies and notices
were not seen.
The refuter's claims and reasons are its own words and are not translated.

## Use

| Command | What it does |
|---|---|
| `/debrief` | Opens the **agent-debrief** panel. It lists the exchanges that can be reviewed and, for each, the real folder the refuter would read. The conversation gets counts only. |
| `/debrief run` | Starts a review for each row the panel marked ▶, at most five at a time, within 10 minutes of the panel showing those rows. It counts only when you enter it yourself (see "Safety in short"). |
| `/debrief run anyway` | The same, on a Claude Code release older than 2.1.318 or a development build. |
| `/debrief map` | Opens the map panel: one arrow per exchange (at the time of its first request), with when it was answered and the review counts. `/debrief map all` also counts the records that could not be linked to an exchange. |
| `/debrief clean` | Deletes this session's records and every record older than 14 days. A review still running keeps its records, and the list of refuter ids is kept. |
| `/debrief clean all` | Deletes everything this plugin keeps in the ledger. |

Notifications carry counts only. They come at two moments:

- When a turn of your main session ends and an answer to review has come in that you have not
  been told about yet: `agent-debrief: 2 answers to review — type /debrief` (the number counts
  every answer waiting). An answer counts as told once a notification counted it, once you typed
  `/debrief` and its brief was shown in the panel, or when it was already there as the session
  started. `/debrief run`, `map` and `clean`, a `/debrief` whose panel could not be shown, and
  another plugin's `/debrief` do not count. A new answer in an exchange you were
  told about (a correction, for example) is told again, also one that came while its exchange was
  under review (at the next turn).
- When a review finishes: `agent-debrief: review done ✅1 ❓1 ❌0`, or `agent-debrief: a review
  failed`. A failed review goes back to the answers to review; it brings no "answers to review"
  notification of its own.

Rarely one notification too many can come (for example right after the plugin is reloaded). A
new answer is told when the next turn ends, unless that count fails (then at a later turn), the
plugin could not keep its list of told answers before a reload, or the ledger was tampered with
(see [SECURITY.md](SECURITY.md)).

The status line under the prompt keeps the same count while answers wait
(`2 answers to review · /debrief`, after the plugin name Claude Code puts in front) and clears
when none is left. A ledger or
agent-list warning there stays, with the count after it. An open brief keeps the rows you saw
until you type `/debrief` again, so its head can show fewer than the status line after a new
answer. In the session that answered, a follow-up question can count as an answer to its own
reply, so that session's status line can show it too.

The claims, evidence and reasons are drawn in the panel, never in the conversation, so your
main session's model does not read them by accident.

The brief groups what it shows: the answers `/debrief run` would review now (▶) or on a later run (·),
each with the folder the refuter will read, the ones it won't start and why, the reviews still running, and one card per
finished review. Every row names the answering session by its message name, the one `ListAgents`
lists and SendMessage takes (`api-server-7c`; two sessions with one name get the first characters
of their session id after it, all but the one seen last, and a session whose name is not known yet shows its folder and
`#3f2a1c`). It says when you asked, what you asked (the first request on one line, `(+1)` when
there were more), when the answer came and how long it took.
A result card looks like this (drawn in a rounded box, the groups in green, yellow and red):

```
api-server-7c
✅1 ❓1 ❌1
asked 13:00
> Make the login handler return 429.
answered 13:30 (30 min later)
reviewed 13:40
  ✅ Confirmed (1)
    • “returns 429 after a failed login”
      src/auth.ts:88
      the handler returns 429 on the sixth failure
  ❓ Needs checking (1)
    • “all tests pass”
      no evidence
      a read-only tool cannot see test results
  ❌ Dismissed (1)
    • “added the v2 command to the install guide”
      docs/install.md:1-40
      no v2 command in that range
```

The text in quotes is the answering session's own words. The map names this session once at the top
and draws one arrow per exchange:

```
agent-debrief · map · updated 14:32
this session is main-e8

this session
 ──▶ api-server-7c
     asked 13:00
     answered 13:30 (30 min later)
     review: ✅1 ❓1 ❌1

this session
 ──▶ worker-55
     asked 14:28
     no answer yet
```

An answer the plugin could pair with its request only by time says "matched by time only".

Times are your computer's local time; a time on another day carries its date (`11/19 09:00`).

## Safety in short

The full list of promises and limits is in [SECURITY.md](SECURITY.md). Every promise maps to a
completion condition in [`docs/DESIGN.md`](docs/DESIGN.md) §7.

- **No network or process calls of its own, no telemetry.** `scripts/check-plugin.mjs` compares
  what the plugin hooks and calls against a fixed allow-list (CI runs it on pushes to `main`
  and on pull requests; a newer push cancels a run still going).
- **Local ledger.** Messages (up to 1,200 characters sent, 2,000 received) and review results
  are kept in a JSON file in your Claude Code configuration folder. Common key and token formats
  are masked before anything is stored; the list is not complete. Entries older than 14 days are
  deleted, except the ids of the refuters the plugin started (no message text, the latest 1,000),
  which it keeps so it can go on refusing them.
- **Reviews start only when you ask.** Only `/debrief run` that you enter yourself starts a
  review, and only for the rows the panel showed you. The plugin ignores the command from
  another plugin, from `claude -p` and from the Agent SDK, and Claude Code refused it through
  Claude's Skill tool (gate G7). Clicking a link in the conversation counts as your own input,
  even a link Claude wrote, so read what a link runs before you click it.
- **The refuter reads only the answering folder.** Its tools are `Read`, `Grep` and `Glob`,
  plus the hand-back call Claude Code uses to return a subagent's answer. Its records may also
  show the server-side `advisor` tool: the API runs it with the refuter's request (which can
  hold what the refuter has read), the guard below does not see it, and the `advisor` cannot reach your files
  (see SECURITY.md, Known limits). The refuter cannot edit files
  or run commands. A guard resolves every path to its real location (Claude Code followed links
  and junctions on the checked versions) and refuses reads outside the folder, reads through any
  link on the way (even one that stays inside), and secret files such as `.env`, keys, `.git/`
  and `.ssh/`. Folders such as a drive root, a home folder, a system folder, or one that overlaps
  the asking session's folder are refused. A session started in a linked folder is reviewed at the
  folder's real location.
- **Other sessions' messages are untrusted.** They reach the refuter inside marked untrusted
  blocks, and the refuter's own answer is kept out of your main conversation.
- **What a review sends.** The refuter is an ordinary subagent: the messages it reviews and the
  files it reads go to the model provider your Claude Code session uses, like any subagent's.

Things it cannot do, among others (see SECURITY.md, "Known limits"):

- Another installed plugin can change what this plugin starts (`agent.spawn`), override its
  guard, or rewrite your `/debrief` into `/debrief run`, because a plugin higher in the chain
  has the last word. Run reviews only with plugins you trust.
- A program running as you can type into your terminal, and what it types looks like your own
  typing, so it could run `/debrief run`.
- The guard exists only while the plugin is loaded. Do not disable or update the plugin while
  a review is running.
- The panel stops review text from slipping into the conversation by accident. It does not stop
  a Claude that sets out to read the ledger file directly, for example in auto mode.

## Development

There is no `package.json` and no runtime dependency. You need Node.js and the `claude` CLI.

```sh
node scripts/check-plugin.mjs
```

This runs `claude plugin validate`, compares the hook and call list with the allow-list in
`docs/DESIGN.md` §7 condition 2, checks the source rules, and runs `claude plugin test .` twice:
once as is and once in a temporary copy whose `ACCEPT_SDK_ORIGIN` is `true`. It also runs `tsc`
when the engine's type files are in `.claude-plugin/types/`; how to put them there is in
[`docs/STRUCTURE.md`](docs/STRUCTURE.md) ("타입 검사"). CI runs the same script, without `tsc`, on
Windows, Linux and macOS (first run 2026-11-23); its log shows how many tests ran.
Most use Windows-shaped synthetic paths; `tests/posix.test.ts` adds Linux-path cases that check only where Claude Code passes
POSIX paths as they are (on Windows they end early and count as passes).

Test data is synthetic only. Never commit real session transcripts or ledger exports. Enable the
pre-commit secret scan once per clone with `git config core.hooksPath .githooks` (it needs
[gitleaks](https://github.com/gitleaks/gitleaks)).

Rules for contributors, people and AI agents alike, are in [AGENTS.md](AGENTS.md). The design
is in [`docs/DESIGN.md`](docs/DESIGN.md), and it changes before the code does.

## License

[MIT](LICENSE)
