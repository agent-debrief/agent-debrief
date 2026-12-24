# Security Policy

## Reporting a vulnerability

Please do not open a public issue for a security problem.
Use GitHub's private vulnerability reporting on this repository
(**Security** tab → **Report a vulnerability**).
We aim to acknowledge a report within 7 days.
A security problem is anything that breaks a promise under "What this plugin does with your data", also when it
is seen on a platform or Claude Code version that was not checked or is listed under known limits below; if you
are not sure whether it is one, report it privately.
In a public issue (its title included), leave out keys and anything that looks like one, the ledger, transcripts,
Claude Code debug logs and hook error output (quote one error line at most, with paths, names, message text and
key-like strings removed), screenshots or recordings of the brief or map panels, the messages your sessions sent
each other, the claims, evidence lines and refuter's reasons from the brief, the contents of the reviewed project's
files, anyone else's text, folder paths, folder, project, session and user names, the model and plan line, and
anything else private. The plugin's replies to `/debrief` commands, its own warnings on the status line (not a status line you set up
yourself) and the fixed reason the brief gives for an answer it will not review may be copied, with paths, names,
message text and key-like strings removed.

## What this plugin does with your data

Each promise below is enforced by a test, or, where it rests on how Claude Code itself
behaves, was checked in a runtime gate (`docs/gates.md`) on the Claude Code version a
release names; `docs/STRUCTURE.md` maps every promise to its condition in `docs/DESIGN.md` §7.

- **No network or process calls of its own, no telemetry.** `scripts/check-plugin.mjs` compares the
  plugin's hook and call list (as `claude plugin validate` reports it) against a fixed allowlist (CI
  runs it on pushes to `main` and on pull requests; a newer push cancels a run still going).
- **Where your data goes.** The ledger is a local file in your Claude Code configuration
  folder. When you run `/debrief`, the refuter is an ordinary Claude Code subagent: like any
  agent, the messages it reviews and the files it reads are sent to the model provider your
  Claude Code session uses. The plugin sends nothing anywhere else. (For tools the API runs itself in
  the refuter's requests, see Known limits.) (Claude Code 2.1.325 documents that
  another installed plugin can read, change or redirect those requests; see the list of what
  other plugins can do below.) (Desktop notifications go
  through Claude Code's notification setting, including any notification hooks you set
  up yourself; they carry counts only.)
- **Stores messages, not files.** The ledger keeps the messages sessions send each other
  (up to 1,200 characters sent and 2,000 received), which session and working folder they
  came from, and review results. Evidence is stored only as `path:line`. Each verdict also
  keeps a one-line reason written by the refuter (120 characters at most); it may paraphrase
  a file it read. Common key and token formats (listed in `docs/DESIGN.md` §②) are redacted
  from every stored text field before anything is cut to length; a stored folder path is
  not altered, and is dropped instead if it looks like it contains a key. The list is not complete: a
  password or secret in a format it does not know is stored as written.
- **Old entries are removed.** Entries older than 14 days are deleted, whichever session
  wrote them, the next time any session records a message, starts, or runs `/debrief`. The
  one exception is the list of refuter ids the plugin started (no message text, at most the
  latest 1,000), which it keeps so it can still refuse those refuters later.
  `/debrief clean all` deletes the whole ledger. In the session where you run it, it also
  clears what the plugin holds in memory, except the ids of the refuters it started and,
  for a review still running, its folder and the paths it has read (no message text),
  which it needs to keep refusing those refuters. Other Claude Code sessions that are open
  at that moment keep what they hold in memory (recent messages from other sessions, the
  last briefing) until they end; Claude Code drops all of it when a session ends. The ledger is a plain-text JSON
  file in your Claude Code configuration folder (`plugins/store/`); uninstalling the plugin
  may leave it there, and you can delete it by hand.
- **Reviews start only when you ask.** `/debrief` shows, in its panel, which folders a review
  would read. Only `/debrief run` that you enter yourself (typed or clicked at the terminal,
  or through Remote Control, where the panel must have been drawn on a screen other than
  the terminal (which screen drew it is what that screen's app reports);
  clicking a link in the conversation counts as your own input,
  even a link Claude wrote, so read what a link runs before you click it)
  starts reviews, and only the ones that panel drew for you in the last 10 minutes; a
  review whose folder or messages changed since then is refused. The panel shows each
  folder's real location (after following links). The plugin ignores the command when
  another plugin runs it, and Claude cannot run it through its Skill tool (Claude Code
  refused this in gate G7, on 2.1.318; not re-checked on 2.1.325). It also ignores the command from `claude -p` or the Agent SDK,
  because Claude can start those from a shell; there is no setting that turns this on. On a
  Claude Code release older than 2.1.318, a development build, or a version it cannot read as a
  plain release number, `/debrief run` stops and asks you to type `/debrief run anyway`. On a later release it was not checked against, `/debrief run`
  starts and says once per session that the version was not checked. A review is refused when the folder is a drive root, a folder of
  home folders (`C:\Users`, `/Users`, `/home`), looks like a home folder, is an operating-system
  folder or inside one (such as `/proc`, `/etc`, `/dev`, `C:\Windows`, `C:\ProgramData`), has a secret-folder
  name in its path (such as `.aws` or `AppData`), or overlaps the top folder of the session
  that asked (the same folder, any folder above it, or a folder inside it). A session started in a
  linked folder is reviewed at the folder's real location; if Claude Code did not resolve it, a
  folder that is a link, lies under one, or does not answer the link check is refused. Each review is limited to 30 model
  turns, and to 80 file reads
  and searches within 10 minutes; the limit stops further reads, not the refuter's writing
  of its answer. These limits do not count requests the API runs itself for the refuter
  (`advisor`), which Claude Code's `/cost` counts as requests; see Known limits.
- **Treats other sessions' messages as untrusted.** The recording hooks never act on a
  message's text. Messages reach the refuter inside marked untrusted blocks. In auto mode,
  Claude Code hands a finished subagent's answer to your main conversation; the plugin
  drops that hand-off for the refuter, so you see one line ("Prompt dropped by a hook:
  agent-debrief: …") and your main conversation receives nothing. While a review is running
  or has just finished (10 minutes; if Claude is answering at that point, until a minute
  after that answer ends), the
  plugin also drops any hand-off from another agent (or from a source Claude Code does not
  name) unless it is a message another session sent you or a known subagent's report.
  Background-task notifications, scheduled prompts, channel and Slack messages, messages
  another session forwarded, automatic continuations and other plugins' prompts are passed
  through, except a background-task notification that names a refuter (by its id, or by the
  fixed beginning of the description the plugin gives a refuter when it starts one). As a second layer,
  any line about to be stored in your main conversation that names a refuter in either way is
  replaced by one fixed line, whichever way it arrived (except lines you typed and messages
  from other sessions already matched as such; the transcript file may still keep a tool's
  structured record), and during a review window Claude's
  tools for pulling queued events and task results (`Poll`, `Yield`, `FetchInboxMessage`, `GetTask`)
  are refused (a list of agents keeps its other rows; only the refuter's row is removed). The briefing, the folder names and the reasons a review was refused are drawn
  in a panel, not in the conversation; the `/debrief` text your main conversation can read
  holds counts only. (Other installed plugins can read the values the panel draws from.
  The panel stops review text from slipping into the conversation by accident; it does not stop a
  Claude that sets out to read it: in auto mode Claude can read the ledger file and
  subagent transcripts on your computer directly.)
  Claims are shown in quotes as the answering session's own words. Once a review is
  finished, every further tool call of its refuter is refused (except a call the API runs
  itself; see Known limits). Your main conversation cannot
  send the refuter messages at all, while it runs or after: such a message would reach it
  outside the untrusted blocks, so the plugin refuses it.
- **The refuter reads only the answering project's folder.** Its tools are `Read`, `Grep`
  and `Glob`, plus the hand-back call Claude Code uses to return a subagent's answer (only
  with its one text field and the engine's common fields, as observed in gate G8); it runs without your CLAUDE.md, starts in the answering session's folder, and
  cannot edit files or run commands. (Its records in an evaluation run on 2.1.318 also show the
  server-side `advisor` tool, which the API runs itself and the plugin's guard does not see;
  see Known limits.)
  A subagent inherits your session's permission mode, so
  this plugin does not rely on permission prompts: its own guard resolves every path
  (following symbolic links and Windows junctions, as measured on the checked versions; see
  below) and refuses any read outside that folder, any path with a link anywhere on the way
  (the folder itself, a folder below it, or the file; even a link that stays inside, such as
  pnpm's `node_modules`), any path of more than 64 parts below the folder (folders and the
  file name together), any
  relative, network or short-name path, any tool input field it does not know, and secret
  files inside it (`.env*`, `*.env`, key files such as `*.pem`, `*.key`, `*.ppk`, `credentials*`, `.git/`, `.ssh/`, `.aws/`, `.claude/`,
  `.config/`, `AppData/` and others listed in `docs/DESIGN.md` §③), matching names without
  regard to letter case or look-alike Unicode spellings; Claude Code's own file reads for
  the refuter (a path written after `@`, files it attaches on its own such as a nearby
  `CLAUDE.md`) are refused or left out too; paths with invisible or
  direction-changing characters are refused. If the guard itself fails, the refuter's call is refused. `Grep`
  and `Glob` return file names only; each name is resolved the same way, and secret files,
  names that lead outside the folder and names with a link on the way (even one that stays
  inside) are removed from the results.
- **It answers one kind of permission prompt for you.** Starting the refuter in a folder does
  not give it permission to read there, so in the default permission mode every read would
  ask you. The plugin turns that prompt into an allow only when all of these hold: the call
  is the refuter's, the tool is `Read`, `Grep` or `Glob` and reports itself read-only, the
  path passes the guard above, and Claude Code's own answer was its "you haven't granted it
  yet" prompt for reading that path, with no rule, hook or plugin behind it. It never
  overrides a deny, an ask rule you wrote in your settings, another plugin's or hook's ask,
  a tool's own safety check, or an organization limit, and it never answers a prompt in
  your main conversation. If this check fails, the refuter's call is refused, not allowed.
- **Short notifications.** Notifications and toasts carry counts only (60 characters at
  most), never message text, claims or reasons. That includes the one that says how many
  answers wait for review. The status line under the prompt carries the same count, after
  any ledger or agent-list warning (fixed texts of the plugin, kept as a code and drawn in the
  shown language; no 60-character limit there). Session names and the text you asked are drawn in the panels only, never in the
  conversation, a notification or the status line.

## Known limits

- The checks in `docs/gates.md` were run on Windows (the records for G1, G9, the human check
  and the plugin-folder check name Windows 11). The repository's tests, including path-guard
  cases with Linux paths (`tests/posix.test.ts`), pass on Linux (WSL Ubuntu 22.04, Claude Code
  2.1.325 and 2.1.330) and in CI on Windows, Linux and macOS (since 2026-11-23; on Windows the Linux-path cases end early
  and count as passes); they answer the file system with synthetic values. No real session was checked on Linux or macOS, so how Claude Code
  reports real paths, links and letter case there was not checked against this plugin. Some
  native macOS and Linux builds have no Grep or Glob (Claude Code's plugin documentation, not
  checked); the refuter then reviews with Read only.
- **Server-side tools in the refuter's requests.** Claude Code can declare tools that the API
  runs itself inside a request. In the refuter's records of an evaluation run on 2.1.318 (not a
  gate) Claude Code declared the `advisor` tool (`docs/gates.md`); whether other versions, accounts or providers declare it, or declare
  other server-side tools, was not checked. Claude Code's plugin type file says Claude Code
  runs nothing for such a call and no hook can refuse, rewrite or answer it. So this plugin's
  guard does not check it and cannot stop it, and the plugin neither records nor counts it (it
  is not in the ledger or the read limit, and the 30-turn limit counts the refuter's turns, not
  `advisor` requests). Since nothing runs on your computer for it, the
  `advisor` cannot read or change your files; it runs at the API with the request Claude Code
  sent there, which can hold what the refuter has read. Nothing in this repository records what exactly the `advisor` receives. Claude
  Code's `/cost` counts its requests. If a refuter's records show it
  using any tool other than `Read`, `Grep`, `Glob`, the hand-back call and `advisor`, whether
  Claude Code runs it (such as `WebSearch`) or the API does, report it
  privately ("Reporting a vulnerability" above).
- The ledger is a plain file that any program running as you can edit, including the
  answering session's own agent. The guard, the permission answer and the hand-off drop do
  not trust it: a running review's folder, limits and refuter ids are held by Claude Code
  for your session (the plugin's session state, which survives a plugin reload and which no
  other program can write). A forged ledger entry can still add a made-up exchange to the
  panel, with a folder of its choosing; the panel shows that folder before you run a
  review, and the folder rules above still apply. A forged entry can also make the panel
  show a review result that no refuter produced, and can make the count-only "answers to
  review" notification and status-line count appear, which only point you to `/debrief`. It can
  also hold that notification back (an entry dated far ahead keeps an exchange's latest answer
  time fixed, so a real follow-up answer in it is not told; the status line still counts the
  exchange) or bring it back at every turn (an entry whose time keeps changing). The
  session names the panels show come from the ledger too (the sender name Claude Code writes
  into each delivered message, else the name a session sent to), so a forged entry can give a
  session a misleading name; a name is shown as words and never decides what is reviewed.
  Likewise a forged pair of a send and its receipt can put up to 200 characters of its own
  into the "what you asked" line of a made-up exchange. Forged entries can also join a real
  exchange: as one more request (`(+1)`, which the refuter reads with the real ones), or as
  its first request, either with a receipt dated before the real one or with a sent entry
  that copies the real request's words under an earlier time and so takes the real receipt.
  The first request then gives the exchange its asked time and its key, and when the key
  changes the exchange's earlier review result no longer shows (it looks unreviewed). This
  follows from how the ledger links and keys exchanges (by times and words any program can
  write) and was so before the request line existed; telling this session's own sends apart
  would need them kept outside the ledger. Names are cleaned of invisible characters, but
  look-alike letters (Cyrillic а, O and 0) can still make a forged name look like another
  session's, and a forged entry dated in the future can take a real session's name without a
  tag (the real session then shows it with a tag). A forged entry cannot make the plugin hide
  lines in your conversation: that check uses only
  refuter ids that Claude Code itself lists or that this session started, and the fixed beginning
  of the refuter description, which is the same for every refuter and is not read from the ledger.
  It can block a message of yours to another session in one case only: when the entry holds an id
  (12 to 64 lowercase letters and digits) that is, letter for letter, the recipient
  you address (letter case and a trailing ` [ref]` tag aside). A send to an id the ledger names is refused so that a refuter started by an earlier
  process stays out of reach; a shorter or merely similar id does not match. It can also
  name one of your own subagents that has already left Claude Code's list as a refuter; that
  subagent's late report is then dropped and waking it again is refused.
- The status line keeps the count of the session ID before `/clear` until the next main
  turn or `/debrief`, since `/clear` does not start the session again. After a reload of the
  plugin, a count still running in the module before the reload may write the line once more
  (not checked whether Claude Code keeps the old module's calls alive), and if the kept
  warning cannot be read back, a count line from before the reload stays until the count or a
  warning changes.
- A file swapped for a link after the guard checks it, read, and swapped back before the
  guard checks again is not caught. Only someone who can write to the answering folder can
  do this.
- `Glob` results are capped at 100 by Claude Code before the plugin sees them. The plugin
  refuses a capped result, but whether a secret-named file matching a pattern exists can
  still show at that boundary (its name's presence, never its content).
- The folder rules know common home locations by name (`C:\Users`, `/Users`, `/home`,
  `/var/home`, WSL's `/mnt/c/Users`, macOS `/System/Volumes/Data/Users`, and `Users` or `home`
  on another volume). A folder of
  home folders elsewhere is not recognised. Extra folders the asking session added with
  `--add-dir` are not checked for overlap. Because a review never reads the asking
  session's folder or any folder above it, a session started in a parent folder (for
  example your home folder, or `~/projects` while the answers came from
  `~/projects/api-server`) cannot review those answers; start it in its own project folder.
- Whether an old refuter can be woken in a resumed session was not tested. The plugin keeps
  the latest 1,000 refuter ids and names it started in the ledger (until `/debrief clean
  all`) so it can still refuse their calls. An id that fell out of that list, or that a
  program running as you deleted from the ledger, is not recognised after a resume.
- A program running as you can type into your terminal (for example with `tmux send-keys`),
  and what it types looks like your own typing, so it could run `/debrief run`. Such a
  program can already read your files without this plugin.
- A folder alias that is not a plain spelling (a Windows `subst` or mapped drive, a Linux
  bind mount) can name the asking session's own folder without matching it. macOS's
  `/System/Volumes/Data` prefix is recognised, and `/.vol/` spellings and folders that hold
  whole volumes (`/Volumes`, `/System`, `/mnt`) are refused.
- Checking where a path really leads follows links. Claude Code's file functions refuse a
  network location without touching it, but whether that also holds when a link inside the
  answering folder points at a network share (`\\host\share`) was not checked; if it does
  not, checking the link could open a connection (on Windows this can send your sign-in
  hash). Only someone who can write to the answering folder can plant such a link: a path
  that is only written in a message is checked by its spelling and never looked up unless it
  is inside the answering folder. These folder checks also run, with no command from you,
  after each main turn for the "answers to review" notification, and for the status-line
  count when a session starts, after `/debrief` and after a review ends.
- Claude Code resolved Windows junctions when the plugin asked for a path's real location
  (gate G8, Claude Code 2.1.318; measured again on 2.1.325, and on 2.1.330 with a one-off
  plugin, which also saw ordinary folders and files report `isLink: false` and a junction
  `isLink: true`). Because a later release runs unchecked, the guard does not rely on that
  alone. It also asks Claude Code, without resolving, whether a folder is a link:
  - when a review starts, for the answering folder and every folder above it;
  - on every read, for the answering folder, every folder below it on the way, and the file.
  It refuses when one is a link or when the answer is missing. This second check relies on
  Claude Code reporting links; if a version changed both, a read through a junction could
  leave the folder until that version is checked. The folders above the answering folder are
  asked only when a review starts: someone who can write there could swap one for a junction
  during a review, which matters only on a version that also stopped resolving junctions.
- While a review is running or has just finished, a message another session sends you
  arrives only if it reaches your conversation exactly as the plugin received it. That held
  for a session that was idle (gate G8); for a message that arrives while Claude is still
  answering it was not observed. If it arrives in another form it is dropped from your
  conversation (you see a dropped-prompt line), and you can still read it in the
  `/debrief` panel. The same happens if another installed plugin changes such a message on
  its way in.
- During that window, a report from one of your own other subagents is passed through only
  while Claude Code still lists that subagent. A report it held back until after the
  subagent left the list is dropped (you see a dropped-prompt line).
- The panel check trusts that what the plugin drew is what you saw. Another installed
  plugin can draw over the panel, and Claude Code can still refuse a drawing after the
  plugin handed it over; in both cases the folder list you see may differ.
- The secret-file list is best effort. The guard checks where a path really leads, but a
  hard link inside the answering folder that points at a file elsewhere keeps its own name
  and is read. Any program running as you can make one without admin rights, including the
  answering session's agent (the party whose answer is being checked) or, in auto mode, a
  Claude session that a message talked into it.
- Files the refuter reads are sent to your model provider and kept in Claude Code's own
  conversation records on your computer, like any subagent's reads. The 14-day removal
  applies to this plugin's ledger only.
- In some failures the plugin blocks more than the refuter: while Claude Code cannot list
  running subagents, it refuses every subagent's tool calls in that session (except calls the
  API runs itself, see above); and if its own
  hand-off check fails, it drops every subagent's hand-off. Each case is shown in the status
  line or as a dropped-prompt line.
- The plugin recognises the refuter's hand-off and the "not granted yet" prompt by the way
  Claude Code 2.1.318 and 2.1.325 word them. If a later version words the prompt differently, the
  plugin stops answering it and you are asked as usual. During a review window hand-offs in an
  unknown framing are dropped; outside that window an unknown framing is passed through. On a
  release older than 2.1.318 or a development build, `/debrief run` asks you to confirm with
  `/debrief run anyway`. A later release runs with a once-per-session note that it was not
  checked: if it changed which hooks Claude Code calls, what they carry, or how it resolves
  links, the refuter's report could reach the conversation or the refuter could read outside
  the target folder until that version is checked. The note is part of the reply of the run
  that already started the review. Other protections that rest on measured behaviour are not
  named in the note: that Grep honours `head_limit: 0` and `offset: 0` (else whether
  forbidden files match could leak), and that Grep and Glob do not follow junctions (else the
  number of matching files outside the folder could show; the names are still filtered). A weekly CI run (`latest`; first run by hand on 2026-11-23) compares the hook
  and call names `plugin validate` reports and runs the plugin's own tests on the newest
  release; the tests build the engine's events by hand, so a changed event shape and a change in
  live behaviour are not caught there. Releases name the Claude Code version they were checked against.
- The guard exists only while the plugin is loaded. Do not disable or update the plugin
  while a review is running (`/debrief` lists running reviews).
- Other installed plugins can defeat the guard: a plugin can rewrite how Claude Code starts
  subagents (`agent.spawn`), answer file lookups with a false real path (`fs.stat`), allow
  a tool call above this plugin (`tool.call`, `tool.check`), or rewrite the values this
  plugin keeps in session state (`state.set`), or rewrite your `/debrief` into
  `/debrief run` before this plugin sees it. They can also read those values (review
  folders, the paths a refuter read, and recent messages from other sessions, up to 4,000
  characters each), see the content of every file the refuter reads
  (through their own `tool.call` hooks) and hear the refuter's whole answer (through
  `turn.complete`). Claude Code 2.1.325 documents that they can also read, rewrite or redirect every
  request Claude Code sends to the model (`http.fetch`), including the refuter's prompt and
  the files it read. This plugin cannot prevent that. Review the plugins
  you install.
- A fork can reuse this plugin's name. Install from this repository
  (`agent-debrief/agent-debrief`), not from a fork with the same name, and run
  `claude plugin validate` on the folder the plugin runs from to see the hooks and calls it
  uses. For an install from a folder, `claude plugin list` names that folder (`Read from:`). For
  an install from GitHub it does not; `<config folder>/plugins/installed_plugins.json` gives the installed copy as `installPath` and the commit
  as `gitCommitSha` (both seen on 2.1.330; that a session runs from `installPath` is inferred: no
  session started after an install was checked, and the session seen applying an installed copy on 2.1.358,
  README "Run from a clone", was not checked for where it ran from). There is no release tag yet.

- Any program running as you can end a running review early by editing the ledger (marking
  its record finished): the plugin treats a finished record as the end of that review. This
  only stops a review; it never lets the refuter read more.
- While you edit the plugin's own files with hot reload on, the previous copy of the plugin
  may finish writes it had started. Claude Code drops that copy; if a write lands anyway, the
  review it belongs to is refused rather than widened.

## Supported versions

Only the latest release receives security fixes.
