// /debrief and its subcommands (DESIGN.md §③ 명령). The conversation text is fixed words and counts only:
// folder names, session names, claims, evidence and reasons are drawn in the panes alone.
import type { EngineInterface } from 'claude-code'

import type { BriefView, ShownList } from '../../types'
import { ACCEPT_SDK_ORIGIN, BRIEF_PANE, MAP_PANE, MIN_VERSION, SHOWN_TTL_MS, VERIFIED_VERSIONS } from '../config'
import { MSG, REF, REV, isLive, msgKeySession, parseRev, randomId } from '../ledger/entries'
import { prune } from '../ledger/prune'
import { storeDelete, storeGet, storeKeys, storeSet } from '../ledger/store'
import { briefShown } from '../shield/guards'
import { tick } from '../verify/identity'
import { MAX_START, fingerprint, notify, readMsgs, resolveTarget, startReviews } from '../verify/run'
import { ensureLoaded, isFull, mem, persist } from '../verify/state'
import { computeBundles } from '../ledger/bundle'
import { buildBrief, buildMap, isRunningRow, reviewable, rowsFor } from './views'
import { restoreStatus, statusCount } from './status'
import { type LabelCode, t, tf } from '../i18n'

type $ = EngineInterface

const S_SHOWN = { plugin: 'agent-debrief', key: 'shownList' } as const
const S_BRIEF = { plugin: 'agent-debrief', key: 'brief' } as const
const S_MAP = { plugin: 'agent-debrief', key: 'map' } as const

/** The fixed replies, in the language set at load (src/i18n.ts). */
export const TEXT = {
  get human(): string {
    return t('human')
  },
  get usage(): string {
    return t('usage')
  },
  get showFirst(): string {
    return t('showFirst')
  },
  get version(): string {
    return tf('version', MIN_VERSION)
  },
}

const isHuman = (kind: string) => kind === 'composer' || kind === 'bridge' || (ACCEPT_SDK_ORIGIN && kind === 'sdk')

/** True when the value was written; false leaves the pane on its previous value. */
async function setState<K extends 'shownList' | 'brief' | 'map'>($: $, key: K, value: unknown): Promise<boolean> {
  try {
    if (key === 'shownList') await $.state.set(S_SHOWN, value as ShownList | null)
    else if (key === 'brief') await $.state.set(S_BRIEF, value as never)
    else await $.state.set(S_MAP, value as never)
    return true
  } catch {
    // The pane shows the previous value; nothing is started from a value not written.
    return false
  }
}

async function openPane($: $, id: string, title: string): Promise<boolean> {
  try {
    return (await $.ui.open({ id, title })).isPlaced === true
  } catch {
    return false
  }
}

/**
 * /debrief: builds the brief, opens the pane, and keeps the shown list only for a person's command on a placed pane.
 * `asked`: the person's own /debrief (not the redraw after a run, which lists what is left, not what arrived).
 */
async function show($: $, kind: string, runNote?: { text: string; clear: boolean }, why?: ReadonlyMap<string, string>, asked = false): Promise<string> {
  const now = await tick($)
  await prune($, now).catch(() => {})
  const session = await $.session.id()
  const root = await $.session.root()
  const listId = randomId(12)
  const { brief, shown } = await buildBrief($, session, root, now, listId)
  if (runNote) {
    brief.runNote = runNote.text
    if (runNote.clear) brief.runNoteClear = true
  }
  if (why) for (const c of brief.candidates) if (why.has(c.bundleKey)) c.note = `지난 run: ${why.get(c.bundleKey)}`
  mem.drawnListId = null
  mem.drawnSurface = null
  const drawn = await setState($, 'brief', brief)
  briefShown.value = true
  const placed = await openPane($, BRIEF_PANE, t('briefTitle'))
  if (isHuman(kind) && (placed || ACCEPT_SDK_ORIGIN)) await setState($, 'shownList', { id: listId, at: now, items: shown } satisfies ShownList)
  else await setState($, 'shownList', null)
  // The person typed /debrief and the pane was placed: the answers this brief lists count as told (no "type
  // /debrief" right after it). An answer recorded after this read is not in it, so a later turn still tells it.
  if (asked && isHuman(kind) && placed && drawn) {
    // The kept table first, so this module's write does not replace one it has not read.
    await restoreTold($)
    briefSeen($, session, brief.candidates.map(c => answerToken(c.bundleKey, c.answeredAt ?? 0)))
  }
  return tf('shown', brief.done, brief.running, brief.remaining)
}

/** True while a /debrief run is starting reviews: a second one at the same moment is refused. */
let runBusy = false
/** Sessions (id and version) already told that this Claude Code version was not checked; a reload tells once more. */
const versionNoted = new Set<string>()

/** A plain release version as numbers (no leading zeros); null for anything else (a development build, a missing base). */
function release(v: string | undefined): [number, number, number] | null {
  const m = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.exec(v ?? '')
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

/** Whether release a is the same as or later than release b. */
function atLeast(a: [number, number, number], b: [number, number, number]): boolean {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return (a[i] ?? 0) > (b[i] ?? 0)
  return true
}

async function run($: $, kind: string, anyway: boolean): Promise<string> {
  if (runBusy) return t('runBusy')
  runBusy = true
  try {
    return await runOnce($, kind, anyway)
  } finally {
    runBusy = false
  }
}

async function runOnce($: $, kind: string, anyway: boolean): Promise<string> {
  // A release not checked but at or above the floor runs, and says so once (the refuter's report is kept out of the
  // conversation by engine behaviour the gates measured; a later version may have changed it).
  let unchecked: string | null = null
  if (!anyway) {
    try {
      const v = await $.session.version()
      const base = v.base ?? v.version
      if (!VERIFIED_VERSIONS.includes(base)) {
        const now = release(base)
        const min = release(MIN_VERSION)
        if (!now || !min || !atLeast(now, min)) return TEXT.version
        unchecked = base
      }
    } catch {
      return TEXT.version
    }
  }
  const now = await tick($)
  let list: ShownList | null = null
  try {
    list = ((await $.state.get(S_SHOWN)).value ?? null) as ShownList | null
  } catch {
    list = null
  }
  const drawnOk = ACCEPT_SDK_ORIGIN || (list !== null && mem.drawnListId === list.id && (kind !== 'bridge' || (mem.drawnSurface !== null && ['mobile', 'desktop', 'vscode'].includes(mem.drawnSurface))))
  if (!list || now - list.at > SHOWN_TTL_MS || !drawnOk) {
    await show($, kind)
    return TEXT.showFirst
  }
  const session = await $.session.id()
  const root = await $.session.root()
  const { rows } = await rowsFor($, session, await readMsgs($), now)
  // Only the rows drawn as ▶ start: the first five of the shown list, oldest last answer first.
  const items = [...list.items].sort((a, b) => a.lastAnswerAt - b.lastAnswerAt).slice(0, MAX_START)
  const go: { bundle: (typeof rows)[number]['bundle']; target: string; fingerprint: string }[] = []
  const why = new Map<string, LabelCode>()
  for (const item of items) {
    const row = rows.find(r => r.bundle.bundleKey === item.bundleKey)
    const live = row !== undefined && (row.status === 'running' || Object.values(mem.reviews).some(r => isFull(r) && r.bundleKey === item.bundleKey && (r.status === 'starting' || r.status === 'running') && isLive(r, now)))
    if (live) {
      why.set(item.bundleKey, '검토 중')
      continue
    }
    if (!row) {
      why.set(item.bundleKey, '보여 준 뒤 바뀜')
      continue
    }
    const t = await resolveTarget($, row.bundle, root)
    const fp = await fingerprint(row.bundle)
    if (!t.ok || t.target !== item.target || fp !== item.fingerprint) {
      why.set(item.bundleKey, '보여 준 뒤 바뀜')
      continue
    }
    go.push({ bundle: row.bundle, target: t.target, fingerprint: fp })
  }
  await setState($, 'shownList', null)
  const out = await startReviews($, go, session)
  for (const k of out.noRoom) why.set(k, '자리 없음')
  for (const id of out.failed) {
    const k = (mem.reviews[id] as { bundleKey?: string } | undefined)?.bundleKey
    if (k) why.set(k, '시작 실패')
  }
  const refused = why.size - out.noRoom.length
  const note = { text: tf('runNote', out.started.length, refused, out.noRoom.length), clear: out.started.length > 0 && why.size === 0 && out.failed.length === 0 && out.noRoom.length === 0 }
  // A new list is drawn for what is left, with each refused bundle's reason; a person's next /debrief run starts from it.
  await show($, kind, note, why)
  const result = tf('runResult', out.started.length, refused + out.noRoom.length)
  if (unchecked === null || out.started.length === 0) return result
  const key = `${session}@${unchecked}`
  if (versionNoted.has(key)) return result
  versionNoted.add(key)
  return `${result}. ${tf('uncheckedVersion', unchecked)}`
}

async function openMap($: $, all: boolean): Promise<string> {
  const now = await tick($)
  const session = await $.session.id()
  // Without the folder the map is still drawn, with no "(이전)" marks.
  const map = await buildMap($, session, await $.session.root().catch(() => ''), now, all)
  await setState($, 'map', map)
  await openPane($, MAP_PANE, 'agent-debrief')
  return t('mapOpened')
}

/** /debrief clean: this session's keys and 14-day-old ones; live rev: and the msg: it points to stay. ref: stays. */
async function clean($: $): Promise<string> {
  const now = await tick($)
  const session = await $.session.id()
  const keys = await storeKeys($)
  const keep = new Set<string>()
  const liveKeys = new Set<string>()
  for (const k of keys) {
    if (!k.startsWith(REV)) continue
    const r = parseRev(await storeGet($, k))
    if (r && isLive(r, now)) {
      keep.add(k)
      liveKeys.add(r.bundleKey)
      const first = r.bundleKey.split('|')[2]
      if (first) keep.add(first)
    }
  }
  // Every message of a running review's bundle stays: its result is checked against them.
  if (liveKeys.size > 0) {
    const msgs = await readMsgs($)
    const askers = new Set([...liveKeys].map(k => k.split('|')[0] ?? ''))
    const bundles = [...askers].flatMap(a => computeBundles(msgs, a).bundles)
    for (const b of bundles) {
      if (!liveKeys.has(b.bundleKey)) continue
      for (const l of b.requests) keep.add(l.s.key).add(l.r.key)
      for (const a of b.answers) {
        keep.add(a.r.key)
        if (a.s) keep.add(a.s.key)
      }
    }
  }
  let n = 0
  for (const k of keys) {
    if (keep.has(k) || k.startsWith(REF)) continue
    let mine = false
    if (k.startsWith(MSG)) mine = msgKeySession(k) === session
    else if (k.startsWith(REV)) mine = parseRev(await storeGet($, k))?.session === session
    if (mine) {
      await storeDelete($, k)
      n++
    }
  }
  n += (await prune($, now)).deleted
  return tf('cleaned', n)
}

/** /debrief clean all: every key of the plugin, and this session's shown values; refuterIds and running reviews stay. */
async function cleanAll($: $): Promise<string> {
  const keys = await storeKeys($)
  let n = 0
  for (const k of keys) {
    if (k.startsWith(MSG) || k.startsWith(REV) || k.startsWith(REF)) {
      await storeDelete($, k)
      n++
    }
  }
  mem.inbound = []
  mem.passed = []
  mem.listAgentsIds = []
  for (const [id, r] of Object.entries(mem.reviews)) {
    if (r.status === 'done' || r.status === 'failed') {
      const slim: { agentId?: string; status: typeof r.status; finishedAt?: number } = { status: r.status }
      if (r.agentId) slim.agentId = r.agentId
      if (r.finishedAt !== undefined) slim.finishedAt = r.finishedAt
      mem.reviews[id] = slim
    }
  }
  await persist($, ['inbound', 'reviews'])
  await setState($, 'shownList', null)
  await setState($, 'brief', null)
  await setState($, 'map', null)
  briefShown.value = false
  return tf('cleanedAll', n)
}

/**
 * Per session id: the answers already told (by a notification, a brief the person opened, or the status line at
 * session start), one token per exchange and the time of its last answer. A new answer in an exchange already told
 * (a follow-up, a correction, an answer after a failed review) is a new token, so it is told again.
 */
const readySeen = new Map<string, Set<string>>()
const answerToken = (bundleKey: string, lastAnswerAt: number) => `${bundleKey}@${lastAnswerAt}`
const S_TOLD = { plugin: 'agent-debrief', key: 'toldAnswers' } as const
const TOLD_MAX_SESSIONS = 20
const TOLD_MAX_TOKENS = 500
/**
 * The table outlives a reload of this module in $.state (module memory starts empty then). Read once per module into
 * `readySeen`; `toldUnknown` is set when the read failed.
 */
let toldRead = false
let toldUnknown = false

async function restoreTold($: $): Promise<void> {
  if (toldRead) return
  toldRead = true
  try {
    const v = (await $.state.get(S_TOLD)).value as unknown
    if (!v || typeof v !== 'object' || Array.isArray(v)) return
    for (const [session, list] of Object.entries(v as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue
      const tokens = list.filter((t): t is string => typeof t === 'string' && t.length <= 400).slice(-TOLD_MAX_TOKENS)
      const had = readySeen.get(session) ?? new Set<string>()
      for (const t of tokens) had.add(t)
      readySeen.set(session, had)
    }
  } catch {
    toldUnknown = true
  }
}

/** Best effort: a failed write leaves the table in this module, as before. */
function keepTold($: $): void {
  const entries = [...readySeen].slice(-TOLD_MAX_SESSIONS).map(([k, v]) => [k, [...v].slice(-TOLD_MAX_TOKENS)] as const)
  try {
    void $.state.set(S_TOLD, Object.fromEntries(entries)).catch(() => {})
  } catch {
    // The table stays in memory.
  }
}
/** Notices run one after another, so a slow one never writes back an older count. */
let readyChain: Promise<void> = Promise.resolve()
/** The newest count asked for: a count that a newer one was asked after writes nothing (the newer one does). */
let readyGen = 0
/**
 * A main turn asked for the notification check and no count has made it yet. Only such a count notifies; an
 * overtaken count leaves the check to the newer one.
 */
let noticePending = false
/**
 * A session start asked for its count and no count has made it yet: the answers that count finds were waiting when
 * the session opened (shown in the status line) and count as notified. Bound to that count's generation: a main
 * turn asked after it overtakes it, so a new answer from that turn is notified (one notice too many, never one missed).
 */
let shownGen = 0

/** A brief the person saw listed these answers: they count as told, and a pending check is answered by it. */
function briefSeen($: $, session: string, tokens: readonly string[]): void {
  const seen = readySeen.get(session) ?? new Set<string>()
  for (const t of tokens) seen.add(t)
  readySeen.delete(session)
  readySeen.set(session, seen)
  noticePending = false
  keepTold($)
}

/** Bumped by resetReady: a count asked before it (taken when asked) writes nothing into the next test's state. */
let readyEpoch = 0

/** Tests start each case from "not counted yet". */
export function resetReady(): void {
  readySeen.clear()
  versionNoted.clear()
  readyChain = Promise.resolve()
  readyEpoch++
  noticePending = false
  shownGen = 0
  toldRead = false
  toldUnknown = false
}

/**
 * Counts the answers to review and shows the count in the status line (src/brief/status.ts); after a main turn
 * (`as: 'turn'`) also a notification when an answer to review has not been told yet (`readySeen`). At session start
 * (`'shown'`) the answers found count as told; after a review's end or a /debrief command (`'quiet'`) nothing is
 * told and nothing is marked told (a brief the person opened marks its own: `briefSeen`). "To review" is what the
 * brief's head counts: a bundle `run` could start (never reviewed, reviewed before a newer answer, failed, timed
 * out) whose folder passes the target rules. The notification shows the same "to review" number as the status line.
 * Counts only (SECURITY.md "Short notifications"): no folder, session or message text. Runs one at a time; never
 * throws.
 */
export function readyNotice($: $, opts: { as?: 'turn' | 'shown' | 'quiet' } = {}): Promise<void> {
  const as = opts.as ?? 'turn'
  // A count that never settles must not stop the ones after it: each waits at most 30 s of the session's clock.
  const gen = ++readyGen
  if (as === 'turn') noticePending = true
  // A start (or a reload, which starts the module again) leaves a pending turn check in place: that turn's answer is
  // told first, then the start marks the rest.
  if (as === 'shown') shownGen = gen
  const epoch = readyEpoch
  readyChain = readyChain
    .then(() => Promise.race([readyCount($, gen, epoch), $.clock.sleep(30_000).catch(() => {})]))
    .catch(() => {})
  return readyChain
}

async function readyCount($: $, gen: number, epoch: number): Promise<void> {
  try {
    await ensureLoaded($)
    // The warning an earlier module of this session showed (a reload): the count goes with it, never in its place.
    await restoreStatus($)
    // The told table an earlier module kept (a reload).
    await restoreTold($)
    const now = await $.clock.now()
    const session = await $.session.id()
    const root = await $.session.root()
    const { rows } = await rowsFor($, session, await readMsgs($), now)
    // tokens: the answers to review now (what the status line counts); live: every exchange with an answer in the
    // ledger, running or reviewed ones too, so a told answer under review is still told when the review fails.
    const tokens: string[] = []
    const live = new Set<string>()
    for (const r of rows) {
      const token = answerToken(r.bundle.bundleKey, r.bundle.lastAnswerAt)
      live.add(token)
      if (!reviewable(r.status) || !(await resolveTarget($, r.bundle, root)).ok) continue
      tokens.push(token)
    }
    const open = tokens.length
    // A newer count was asked for while this one ran: that one decides (and makes a pending notification check).
    if (gen !== readyGen || epoch !== readyEpoch) return
    statusCount($, open)
    // The session-start count itself (not overtaken): the answers it found were waiting and count as notified. If it
    // failed or was overtaken, the mark goes with it (a later count never takes it over).
    // Answers that left the ledger are forgotten; every other told answer stays told.
    const told = new Set([...(readySeen.get(session) ?? [])].filter(t => live.has(t)))
    const atStart = shownGen === gen
    if (atStart) shownGen = 0
    // A main turn's check (its own count, or the newer count that overtook it): tell when an answer to review has not
    // been told, then mark them all told.
    if (noticePending) {
      noticePending = false
      if (tokens.some(t => !told.has(t))) await notify($, tf('readyToReview', open).slice(0, 60))
      for (const t of tokens) told.add(t)
    }
    // The session-start count itself (not overtaken): every exchange waiting or under review counts as told. If it
    // failed or was overtaken, the mark goes with it. A quiet count marks nothing (that would take a main turn's check
    // away from a new answer).
    // Only a session with no table yet (a new or resumed session) and a kept table that could be read. A reload reads
    // its kept table back, and a second start in the same module holds one already: either way an answer that came in
    // just before it is still told at the next turn.
    if (atStart && !readySeen.has(session) && !toldUnknown) for (const t of live) told.add(t)
    readySeen.delete(session)
    readySeen.set(session, told)
    keepTold($)
  } catch {
    // No notification (a pending check waits for the next count) and the status line keeps its last count; the
    // brief still lists them.
  }
}

/** turn.complete and session.start: redraw the pane values that are open; the shown list and its rows stay. */
export async function refreshViews($: $): Promise<void> {
  try {
    const now = await $.clock.now()
    const session = await $.session.id()
    const had = (await $.state.get(S_BRIEF)).value as BriefView | null
    if (had) {
      // Results and counts are redrawn; the list a person saw (its rows and id) stays as it was shown.
      const { brief } = await buildBrief($, session, await $.session.root(), now, had.listId ?? randomId(12))
      // The rows a person saw stay; running rows are not part of that list (they come after it and `run` never
      // starts them), so they are redrawn, and the counts follow the rows drawn.
      const kept = had.candidates.filter(c => !isRunningRow(c))
      // A kept row whose review has since started stays where the person saw it, not drawn twice.
      const keptKeys = new Set(kept.map(c => c.bundleKey))
      const candidates = [...kept, ...brief.candidates.filter(c => isRunningRow(c) && !keptKeys.has(c.bundleKey))]
      const next: BriefView = { ...brief, candidates, remaining: kept.filter(c => !c.refusal).length, refused: kept.filter(c => c.refusal).length }
      if (had.listId) next.listId = had.listId
      else delete next.listId
      if (had.runNote) next.runNote = had.runNote
      if (had.runNote && had.runNoteClear === true) next.runNoteClear = true
      await setState($, 'brief', next)
    }
    // The map's folder only places "(이전)": without it the map is still redrawn (the brief above needs the real one).
    if ((await $.state.get(S_MAP)).value) await setState($, 'map', await buildMap($, session, await $.session.root().catch(() => ''), now, false))
  } catch {
    // The panes keep their last value.
  }
}

/** /debrief: the reply, then the status line's count again (a run or a clean changes it). */
export async function onCommand($: $, e: { args: string; origin: { kind: string } }): Promise<{ text: string }> {
  const out = await commandReply($, e)
  // The status line's count after the command (a run or a clean changes it). A brief the person saw has already
  // set the notification baseline (show); this count only follows.
  void readyNotice($, { as: 'quiet' })
  return out
}

async function commandReply($: $, e: { args: string; origin: { kind: string } }): Promise<{ text: string }> {
  await ensureLoaded($)
  const args = e.args.trim().replace(/\s+/g, ' ').toLowerCase()
  const kind = String(e.origin?.kind)
  const human = isHuman(kind)
  if (args === '') return { text: await show($, kind, undefined, undefined, true) }
  if (args === 'map') return { text: await openMap($, false) }
  if (args === 'map all') return { text: await openMap($, true) }
  if (args === 'run' || args === 'run anyway' || args === 'clean' || args === 'clean all') {
    if (!human) return { text: TEXT.human }
    if (args === 'run') return { text: await run($, kind, false) }
    if (args === 'run anyway') return { text: await run($, kind, true) }
    if (args === 'clean') return { text: await clean($) }
    return { text: await cleanAll($) }
  }
  return { text: TEXT.usage }
}

export { msgKeySession }
