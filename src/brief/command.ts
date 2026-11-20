// /debrief and its subcommands (DESIGN.md §③ 명령). The conversation text is fixed words and counts only:
// folder names, session names, claims, evidence and reasons are drawn in the panes alone.
import type { EngineInterface } from 'claude-code'

import type { BriefView, ShownList } from '../../types'
import { ACCEPT_SDK_ORIGIN, BRIEF_PANE, MAP_PANE, SHOWN_TTL_MS, VERIFIED_VERSIONS } from '../config'
import { MSG, REF, REV, isLive, msgKeySession, parseRev, randomId } from '../ledger/entries'
import { prune } from '../ledger/prune'
import { storeDelete, storeGet, storeKeys, storeSet } from '../ledger/store'
import { briefShown } from '../shield/guards'
import { tick } from '../verify/identity'
import { MAX_START, fingerprint, notify, readMsgs, resolveTarget, startReviews } from '../verify/run'
import { ensureLoaded, isFull, mem, persist } from '../verify/state'
import { computeBundles } from '../ledger/bundle'
import { buildBrief, buildMap, isRunningRow, rowsFor } from './views'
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
    return t('version')
  },
}

const isHuman = (kind: string) => kind === 'composer' || kind === 'bridge' || (ACCEPT_SDK_ORIGIN && kind === 'sdk')

async function setState<K extends 'shownList' | 'brief' | 'map'>($: $, key: K, value: unknown): Promise<void> {
  try {
    if (key === 'shownList') await $.state.set(S_SHOWN, value as ShownList | null)
    else if (key === 'brief') await $.state.set(S_BRIEF, value as never)
    else await $.state.set(S_MAP, value as never)
  } catch {
    // The pane shows the previous value; nothing is started from a value not written.
  }
}

async function openPane($: $, id: string, title: string): Promise<boolean> {
  try {
    return (await $.ui.open({ id, title })).isPlaced === true
  } catch {
    return false
  }
}

/** /debrief: builds the brief, opens the pane, and keeps the shown list only for a person's command on a placed pane. */
async function show($: $, kind: string, runNote?: string, why?: ReadonlyMap<string, string>): Promise<string> {
  const now = await tick($)
  await prune($, now).catch(() => {})
  const session = await $.session.id()
  const root = await $.session.root()
  const listId = randomId(12)
  const { brief, shown } = await buildBrief($, session, root, now, listId)
  if (runNote) brief.runNote = runNote
  if (why) for (const c of brief.candidates) if (why.has(c.bundleKey)) c.note = `지난 run: ${why.get(c.bundleKey)}`
  mem.drawnListId = null
  mem.drawnSurface = null
  await setState($, 'brief', brief)
  briefShown.value = true
  const placed = await openPane($, BRIEF_PANE, t('briefTitle'))
  if (isHuman(kind) && (placed || ACCEPT_SDK_ORIGIN)) await setState($, 'shownList', { id: listId, at: now, items: shown } satisfies ShownList)
  else await setState($, 'shownList', null)
  return tf('shown', brief.done, brief.running, brief.remaining)
}

/** True while a /debrief run is starting reviews: a second one at the same moment is refused. */
let runBusy = false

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
  if (!anyway) {
    try {
      const v = await $.session.version()
      if (!VERIFIED_VERSIONS.includes(v.base ?? v.version)) return TEXT.version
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
  const note = tf('runNote', out.started.length, refused, out.noRoom.length)
  // A new list is drawn for what is left, with each refused bundle's reason; a person's next /debrief run starts from it.
  await show($, kind, note, why)
  return tf('runResult', out.started.length, refused + out.noRoom.length)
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

/** Per session id: how many answers could start a review at the last count (absent: not counted yet). */
const readySeen = new Map<string, number>()
/** Notices run one after another, so a slow one never writes back an older count. */
let readyChain: Promise<void> = Promise.resolve()
/** The newest count asked for: a count that timed out and finishes late writes nothing. */
let readyGen = 0

/** Tests start each case from "not counted yet". */
export function resetReady(): void {
  readySeen.clear()
  readyChain = Promise.resolve()
  readyGen = 0
}

/**
 * After a main turn: a notification when more new answers could start a review than at the last count. A new
 * answer is one never reviewed (`none`) or one that came after its review (`done-new`), and only one whose folder
 * passes the target rules counts, as the brief's "To review" does. Counts only (SECURITY.md "Short notifications"):
 * no folder, session or message text. Runs one at a time; never throws.
 */
export function readyNotice($: $): Promise<void> {
  // A count that never settles must not stop the ones after it: each waits at most 30 s of the session's clock.
  const gen = ++readyGen
  readyChain = readyChain
    .then(() => Promise.race([readyCount($, gen), $.clock.sleep(30_000).catch(() => {})]))
    .catch(() => {})
  return readyChain
}

async function readyCount($: $, gen: number): Promise<void> {
  try {
    await ensureLoaded($)
    const now = await $.clock.now()
    const session = await $.session.id()
    const root = await $.session.root()
    const { rows } = await rowsFor($, session, await readMsgs($), now)
    let n = 0
    for (const r of rows) if ((r.status === 'none' || r.status === 'done-new') && (await resolveTarget($, r.bundle, root)).ok) n++
    // A newer count was asked for while this one ran past its 30 s: that one decides.
    if (gen !== readyGen) return
    if (n > (readySeen.get(session) ?? 0)) await notify($, tf('readyToReview', n).slice(0, 60))
    readySeen.set(session, n)
  } catch {
    // No notification; the brief still lists them.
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
      await setState($, 'brief', next)
    }
    // The map's folder only places "(이전)": without it the map is still redrawn (the brief above needs the real one).
    if ((await $.state.get(S_MAP)).value) await setState($, 'map', await buildMap($, session, await $.session.root().catch(() => ''), now, false))
  } catch {
    // The panes keep their last value.
  }
}

export async function onCommand($: $, e: { args: string; origin: { kind: string } }): Promise<{ text: string }> {
  await ensureLoaded($)
  const args = e.args.trim().replace(/\s+/g, ' ').toLowerCase()
  const kind = String(e.origin?.kind)
  const human = isHuman(kind)
  if (args === '') return { text: await show($, kind) }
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
