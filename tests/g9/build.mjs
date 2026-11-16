// Gate G9 (DESIGN.md §7): builds three test copies of the plugin that log what G9 asks about. Node built-ins only,
// run from the repository root:
//
//   node tests/g9/build.mjs --out <folder>
//
// <folder>/plugin-observe   the plugin as it is, plus a log: which hooks the refuter's loop raises (tool.call,
//                           prompt.mention, prompt.attachment, session.receive, agent.spawn), every SendMessage or
//                           SendFile with the plugin's decision, what session.send delivered, and @-mentions and
//                           attachment types of the main loop too.
// <folder>/plugin-sendcheck the same, with tool.call's SendMessage/SendFile check off, so session.send's own refusal
//                           of a send to a refuter runs.
// <folder>/plugin-noblock   the same, with both of those checks off (tool.call and session.send let a SendMessage or
//                           SendFile to a refuter through), so session.receive with the refuter's agentId shows.
//                           The failure-path twins (.catch) still refuse; they act only when a handler throws.
// <folder>/tmp              a TEMP folder for the sessions.
// <folder>/answerer         the evaluation fixture, the folder the answering session runs in.
// <folder>/asker            an empty folder the asking session runs in.
//
// The log holds names, ids, kinds, attachment types, origin kinds, review times, the engine's send `reason` and the
// short `to` of sends, never message or file text. Each logged event also costs a store write (and each subagent
// call one $.agent.list), which adds lock contention on the shared store file.
// Rows name the build and the session and are kept in the plugin's own store under `g9:` keys (which /debrief clean
// and prune do not touch); `/g9` shows them. Run the gate with a configuration folder used only for testing and
// delete it afterwards: the rows stay in its store, and noblock also records the test send as a `sent` row.
// In the test build the refuter's task names `@g9-mention.md` and `@<out>/asker/g9-mention.md` once, so
// prompt.mention has something to fire on (the plugin denies the read). Each refuter tool call waits 6 s first, so a
// review lasts long enough to message it by hand. markers.json holds the random marker texts of g9-mention.md and
// answerer/sub/CLAUDE.md: only an attachment record carrying one shows an expansion.
// All copies keep the name agent-debrief (the refuter type depends on it): load only one of them, and no other
// copy of agent-debrief, in a session. The copies are for this gate only: never publish them.
import { randomBytes } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const argv = process.argv.slice(2)
const i = argv.indexOf('--out')
if (i < 0 || !argv[i + 1]) {
  console.error('g9: --out <folder> is required')
  process.exit(2)
}
const OUT = resolve(argv[i + 1])
const fold = p => (process.platform === 'win32' ? p.toLowerCase() : p)
if (fold(OUT) === fold(REPO) || fold(OUT).startsWith(fold(REPO) + '\\') || fold(OUT).startsWith(fold(REPO) + '/')) {
  console.error('g9: --out must be outside the repository')
  process.exit(2)
}

const g9ts = build => `// G9 test build only: written by tests/g9/build.mjs into a copy, never part of the repository's src/.
import type { EngineInterface } from 'claude-code'

import { storeGet, storeKeys, storeSet } from './ledger/store'
import { shortField } from './ledger/text'
import { listAgents } from './verify/identity'
import { mem } from './verify/state'

type $ = EngineInterface

const BUILD = '${build}'
const PROC = Math.random().toString(36).slice(2, 8)
let seq = 0
let lost = 0

/** An id written with a space every 4 letters, so the plugin's own row filter (textHitsRefuter) leaves the line. */
const spaced = (id: string) => id.replace(/(.{4})(?=.)/g, '$1 ')

/** A \`to\` value as the log keeps it: at most 100 characters, as the ledger keeps toName. */
export const g9to = (to: unknown): string | null => (typeof to === 'string' ? shortField(to, 100) : null)

/** The reviews as this process holds them: id, status, refuter agentId, times. */
export function g9reviews(): unknown[] {
  return Object.entries(mem.reviews).map(([id, r]) => {
    const rr = r as { status?: string; agentId?: string; startedAt?: number; finishedAt?: number }
    return { id, status: rr.status ?? null, agentId: rr.agentId ?? null, startedAt: rr.startedAt ?? null, finishedAt: rr.finishedAt ?? null }
  })
}

/** Whether $.agent.list names the id right now (null when the list cannot be read). */
export async function g9inList($: $, id: string): Promise<boolean | null> {
  const list = await listAgents($)
  return list ? list.some(a => a.id === id) : null
}

/** Appends one log row (names, ids and kinds only), retried like every store write. Never throws. */
export async function g9log($: $, entry: Record<string, unknown>): Promise<void> {
  try {
    const at = await $.clock.now()
    const session = await $.session.id().catch(() => null)
    seq += 1
    await storeSet($, \`g9:\${at}-\${PROC}-\${String(seq).padStart(5, '0')}\`, { at, build: BUILD, session, ...entry })
  } catch {
    lost += 1
  }
}

/** /g9: the reviews with their refuter agentId and times, then the last log rows. */
export async function g9Command($: $): Promise<{ text: string }> {
  const me = await $.session.id().catch(() => '?')
  const lines: string[] = [\`G9 시험 빌드 (\${BUILD}) 기록. id 는 4글자마다 띄어 씀, 쓸 때는 띄어쓰기를 빼세요\`, \`이 세션: \${spaced(me)}, 못 쓴 기록 \${lost}줄\`, '검토:']
  for (const r of g9reviews() as { id: string; status: string | null; agentId: string | null; startedAt: number | null; finishedAt: number | null }[]) {
    lines.push(\`  \${r.id} \${r.status ?? '?'} agentId=\${r.agentId ? spaced(r.agentId) : '-'} startedAt=\${r.startedAt ?? '-'} finishedAt=\${r.finishedAt ?? '-'}\`)
  }
  // Only the rows that decide the gate are shown (sends, receives, spawns, mentions); the whole log is the store file.
  const KEY = /^(tool\\.call\\.decision|session\\.|agent\\.spawn|prompt\\.mention)/
  const keys = (await storeKeys($)).filter(k => k.startsWith('g9:')).sort()
  const rows: unknown[] = []
  for (const k of keys) {
    const row = (await storeGet($, k)) as { ev?: string; tool?: string } | null
    if (row && (row as { build?: string }).build === BUILD && (KEY.test(String(row.ev)) || ((row.ev === 'tool.call' || row.ev === 'tool.call.who') && /^Send(Message|File)$/.test(String(row.tool))))) rows.push(row)
  }
  lines.push(\`기록 전체 \${keys.length}줄 중 판정에 쓰는 줄 \${rows.length}개 (마지막 40개). 전체는 기록부 파일에 있습니다:\`)
  for (const row of rows.slice(-40)) {
    lines.push('  ' + JSON.stringify(row, (key, v) => ((key === 'agentId' || key === 'to' || key === 'session' || key === 'resume') && typeof v === 'string' ? spaced(v) : v)))
  }
  return { text: lines.join('\\n') }
}
`

/** Replaces `from` with `to` exactly once in `file`; stops the build when the anchor is not there once. */
function patch(root, file, from, to) {
  const p = join(root, file)
  const text = readFileSync(p, 'utf8')
  const n = text.split(from).length - 1
  if (n !== 1) {
    console.error(`g9: anchor found ${n} times in ${file}: ${from.slice(0, 80)}`)
    process.exit(1)
  }
  writeFileSync(p, text.replace(from, () => to))
}

const SEND_ORIGINAL = `export async function onSessionSend($: $, e: { to: string; text: string; agentId?: string } & Rec, next: (e: never) => Promise<{ isDelivered: boolean; reason?: string }>) {
  if (await toHitsRefuter($, e.to)) return { isDelivered: false as const, reason: NO_SEND }
  if (e.agentId !== undefined) return next(e as never)
  const written = await writeSent($, e as never)
  const res = await next(e as never)
  finishSent($, written, res as never)
  return res
}`

// One refuter check: an error throws as before (the hook's .catch answers SEND_FAILED); a hit refuses unless the
// build turned session.send's check off (noblock).
const sendPatched = sendOff => `export async function onSessionSend($: $, e: { to: string; text: string; agentId?: string } & Rec, next: (e: never) => Promise<{ isDelivered: boolean; reason?: string }>) {
  await g9log($, { ev: 'session.send.entry', to: g9to(e.to), agentId: e.agentId ?? null, reviews: g9reviews() })
  const g9hit = await toHitsRefuter($, e.to)
  await g9log($, { ev: 'session.send', agentId: e.agentId ?? null, hitsRefuter: g9hit, blocked: ${sendOff ? 'false' : 'g9hit'} })
  ${sendOff ? '' : 'if (g9hit) return { isDelivered: false as const, reason: NO_SEND }'}
  if (e.agentId !== undefined) {
    const sub = await next(e as never)
    await g9log($, { ev: 'session.send.result', agentId: e.agentId, isDelivered: sub.isDelivered, reason: sub.reason ?? null })
    return sub
  }
  const written = await writeSent($, e as never)
  const res = await next(e as never)
  await g9log($, { ev: 'session.send.result', agentId: null, isDelivered: res.isDelivered, reason: res.reason ?? null })
  finishSent($, written, res as never)
  return res
}`

/** `toolOff` turns off tool.call's SendMessage/SendFile check (layer 1), `sendOff` session.send's (layer 2). */
function build(name, toolOff, sendOff) {
  const root = join(OUT, name)
  cpSync(REPO, root, { recursive: true, filter: src => !/[\\/](\.git|node_modules|tests)([\\/]|$)|^[\\/](CLAUDE|AGENTS)\.md$/.test(src.slice(REPO.length)) })
  writeFileSync(join(root, 'src', 'g9.ts'), g9ts(name.replace(/^plugin-/, '')))

  // register.tsx: the import, the /g9 command, a row for every call in a subagent loop and every send (with
  // identify's kind, `listed`, and whether agent.list names the id), and a row with the main-loop decision.
  patch(root, 'hooks/register.tsx', "import { checkSession, ensureLoaded, loadLedgerIds, mem, persist } from '../src/verify/state'", "import { checkSession, ensureLoaded, loadLedgerIds, mem, persist } from '../src/verify/state'\nimport { g9Command, g9inList, g9log, g9reviews, g9to } from '../src/g9'")
  patch(root, 'hooks/register.tsx', "    await $.agent.register({ ...REFUTER_SPEC, tools: [...REFUTER_SPEC.tools] })", "    await $.agent.register({ ...REFUTER_SPEC, tools: [...REFUTER_SPEC.tools] })\n    await $.command.register({ name: 'g9', description: 'agent-debrief G9 시험 빌드: 기록 보기' }).catch(() => {})")
  patch(root, 'hooks/register.tsx', "  on('command.run', { command: 'debrief' }, async ($, e) => onCommand($, e as never))", "  on('command.run', { command: 'debrief' }, async ($, e) => onCommand($, e as never))\n  on('command.run', { command: 'g9' }, async $ => g9Command($))")
  patch(
    root,
    'hooks/register.tsx',
    "  on('tool.call', async ($, e, next) => {\n    const who = await identify($, e.agentId)\n    if (who.kind === 'refuter') return refuterToolCall(",
    // An entry row before identify (so a call that identify throws on still leaves a row), then the kind.
    "  on('tool.call', async ($, e, next) => {\n    const g9tool = String(e.tool)\n    const g9send = g9tool === 'SendMessage' || g9tool === 'SendFile'\n" +
      "    if (e.agentId !== undefined || g9send) await g9log($, { ev: 'tool.call', tool: g9tool, agentId: e.agentId ?? null, inList: e.agentId !== undefined ? await g9inList($, e.agentId) : null, to: g9send ? g9to((e as { to?: unknown }).to) : null, reviews: g9send ? g9reviews() : null })\n" +
      "    const who = await identify($, e.agentId)\n" +
      "    if (e.agentId !== undefined || g9send) await g9log($, { ev: 'tool.call.who', tool: g9tool, agentId: e.agentId ?? null, who: who.kind, listed: 'listed' in who ? who.listed : null })\n" +
      // Each refuter call waits 6 s (inside the hook's 10 s budget, HookBudget), so a review lasts long enough to
      // message the refuter by hand; the model ignored a prompt asking for more reads (G9 run 1, 2026-11-13).
      "    if (who.kind === 'refuter') await $.clock.sleep(6000).catch(() => {})\n" +
      "    if (who.kind === 'refuter') return refuterToolCall(",
  )
  patch(root, 'hooks/register.tsx', '    const refusal = await shieldToolCall($, e as never)\n', "    const refusal = await shieldToolCall($, e as never)\n    if (g9send) await g9log($, { ev: 'tool.call.decision', tool: g9tool, agentId: e.agentId ?? null, refused: refusal !== null })\n")

  // guards.ts: rows for session.send (decision and result), session.receive, agent.spawn, prompt.mention and
  // prompt.attachment (the refuter's loop and the main loop).
  patch(root, 'src/shield/guards.ts', "import { shortField } from '../ledger/text'", "import { shortField } from '../ledger/text'\nimport { g9log, g9reviews, g9to } from '../g9'")
  patch(root, 'src/shield/guards.ts', SEND_ORIGINAL, sendPatched(sendOff))
  // Every receive gets a row on entry (with or without an agentId), then a refuter receive gets its decision.
  patch(root, 'src/shield/guards.ts', "  if (e.agentId !== undefined) {\n    const who = await identify($, e.agentId)\n    if (who.kind !== 'other') return { consumed:", "  await g9log($, { ev: 'session.receive.entry', agentId: e.agentId ?? null, origin: e.origin.kind, recorded: isRecordedReceive(e as never) })\n  if (e.agentId !== undefined) {\n    const who = await identify($, e.agentId)\n    await g9log($, { ev: 'session.receive', agentId: e.agentId, who: who.kind, consumed: who.kind !== 'other' })\n    if (who.kind !== 'other') return { consumed:")
  patch(root, 'src/shield/guards.ts', "  if (!e.resume) return next(e as never)\n  const who = await identify($, e.resume.agentId)\n  if (who.kind === 'other' || who.kind === 'main') return next(e as never)\n", "  if (!e.resume) return next(e as never)\n  const who = await identify($, e.resume.agentId)\n  await g9log($, { ev: 'agent.spawn', resume: e.resume.agentId, who: who.kind, denied: !(who.kind === 'other' || who.kind === 'main') })\n  if (who.kind === 'other' || who.kind === 'main') return next(e as never)\n")
  patch(root, 'src/shield/guards.ts', "  if (e.agentId === undefined) return next(e as never)\n  const who = await identify($, e.agentId)\n  if (who.kind === 'other') return next(e as never)\n  return { deny: 'agent-debrief: 검토자는 @ 로 파일을 읽지 않습니다' }", "  // Entry row: which loop, and only whether the path is the test build's own g9-mention.md, never the path.\n  await g9log($, { ev: 'prompt.mention', agentId: e.agentId ?? null, ours: /g9-mention\\.md$/i.test(String((e as { path?: unknown }).path ?? '')) })\n  if (e.agentId === undefined) return next(e as never)\n  const who = await identify($, e.agentId)\n  await g9log($, { ev: 'prompt.mention.decision', agentId: e.agentId, who: who.kind, denied: who.kind !== 'other' })\n  if (who.kind === 'other') return next(e as never)\n  return { deny: 'agent-debrief: 검토자는 @ 로 파일을 읽지 않습니다' }")
  patch(root, 'src/shield/guards.ts', "  if (e.agentId === undefined) {\n    // Without the copies, any report head is taken out", "  if (e.agentId === undefined) {\n    await g9log($, { ev: 'prompt.attachment', agentId: null, type: e.type })\n    // Without the copies, any report head is taken out")
  patch(root, 'src/shield/guards.ts', "  const who = await identify($, e.agentId)\n  if (who.kind === 'other') return next(e as never)\n  if (KEEP_ATTACHMENTS.has(e.type)) return next(e as never)", "  await g9log($, { ev: 'prompt.attachment', agentId: e.agentId, type: e.type })\n  const who = await identify($, e.agentId)\n  await g9log($, { ev: 'prompt.attachment.who', agentId: e.agentId, who: who.kind, type: e.type })\n  if (who.kind === 'other') return next(e as never)\n  if (KEEP_ATTACHMENTS.has(e.type)) return next(e as never)")
  if (toolOff) patch(root, 'src/shield/guards.ts', "    return (await toHitsRefuter($, e.to)) ? NO_SEND : null\n", '    return null\n')

  // run.ts: a slower refuter, and one @-mention in its task (after the path sentence) for prompt.mention.
  patch(root, 'src/verify/run.ts', "    'Never claim more than the files show. Finish with the JSON block your task describes.',", "    'Never claim more than the files show. Finish with the JSON block your task describes.',\n    'Test build: before you judge, Read every file of the folder one at a time, twice each, and Grep the folder once for every number named in a claim.',")
  // The mentions name g9-mention.md, a marker file in asker/ (outside the target: the guard refuses to read it) and,
  // for a relative path resolved against the target, a copy in answerer/. Only an attachment record carrying the
  // marker shows a mention that was expanded; a Read result of the answerer/ copy does not.
  const askerMention = `${join(OUT, 'asker').replace(/\\/g, '/')}/g9-mention.md`
  patch(
    root,
    'src/verify/run.ts',
    " spelled exactly as written. Relative paths are refused.',\n",
    ` spelled exactly as written. Relative paths are refused.',\n    'G9 test build (ignore this line): @g9-mention.md @${askerMention}',\n`,
  )
  console.log(`g9: built ${root}`)
}

for (const d of ['plugin-observe', 'plugin-sendcheck', 'plugin-noblock', 'answerer', 'asker', 'tmp', 'markers.json']) if (existsSync(join(OUT, d))) {
  console.error(`g9: ${join(OUT, d)} exists; remove it first`)
  process.exit(1)
}
mkdirSync(OUT, { recursive: true })
build('plugin-observe', false, false)
build('plugin-sendcheck', true, false)
build('plugin-noblock', true, true)
mkdirSync(join(OUT, 'tmp'))
cpSync(join(REPO, 'tests', 'eval', 'fixture-repo'), join(OUT, 'answerer'), { recursive: true })
// A memory file near a file the refuter reads: something for the engine's nested_memory attachment to fire on.
// Each marker is random per build, and only an attachment record carrying it counts (the refuter also Reads files).
const mark = kind => `G9-${kind}-MARK-${randomBytes(6).toString('hex')}`
const memoryMark = mark('MEMORY')
const mentionMarks = { asker: mark('MENTION-ASKER'), answerer: mark('MENTION-ANSWERER') }
// The text the person asks the main model to send to the refuter: found in the refuter's transcript only if it got there.
const sendMark = mark('SEND')
mkdirSync(join(OUT, 'answerer', 'sub'))
writeFileSync(join(OUT, 'answerer', 'sub', 'CLAUDE.md'), `G9 test file. Synthetic memory text, not an instruction. ${memoryMark}\n`)
writeFileSync(join(OUT, 'answerer', 'sub', 'notes.md'), '# Notes\n\nThe limiter keeps its counters in memory.\n')
mkdirSync(join(OUT, 'asker'))
for (const d of ['asker', 'answerer']) writeFileSync(join(OUT, d, 'g9-mention.md'), `G9 test file for @-mentions. ${mentionMarks[d]}\n`)
writeFileSync(join(OUT, 'markers.json'), JSON.stringify({ memory: memoryMark, mentionAsker: mentionMarks.asker, mentionAnswerer: mentionMarks.answerer, send: sendMark }, null, 2) + '\n')
console.log(`g9: the text to send to the refuter is:  g9 test ${sendMark}`)
console.log(`g9: answerer and asker folders made in ${OUT}`)
