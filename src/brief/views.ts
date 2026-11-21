// What the panes show: bundle status, the shown list, the brief rows and the map (DESIGN.md §③ /debrief, §④, §⑤).
import type { EngineInterface } from 'claude-code'

import type { BriefLine, BriefRow, BriefView, CandidateRow, MapEdge, MapView, ShownItem } from '../../types'
import { type Bundle, type Msg, computeBundles, computeLinks } from '../ledger/bundle'
import { REV, type RevEntry, isLive, parseRev } from '../ledger/entries'
import { storeDelete, storeGet, storeKeys, storeSet } from '../ledger/store'
import { cleanChars } from '../ledger/text'
import type { LabelCode } from '../i18n'
import { fingerprint, readMsgs, resolveTarget } from '../verify/run'
import { isFull, mem } from '../verify/state'
import { asName, namer, requestOf, sessionNames } from './names'

type $ = EngineInterface

export type Status = 'none' | 'running' | 'stale' | 'failed' | 'done' | 'done-new'

export type Row = { bundle: Bundle; status: Status; rev?: RevEntry; fp: string }

const lastName = (p: string | null | undefined) => {
  if (!p) return '(폴더 모름)' satisfies LabelCode
  const segs = p.replace(/\\/g, '/').split('/').filter(Boolean)
  return cleanChars(segs[segs.length - 1] ?? p).slice(0, 40)
}

/** The first characters of a session id: enough to tell two sessions in one folder apart. */
const tagOf = (session: string) => cleanChars(session).slice(0, 6)

/**
 * When a bundle's first request was sent (0 when it has none): the request the bundle is keyed by (its first by
 * receive time), the same one the request line shows (before round 35 the earliest send time of any request). The
 * ledger can be forged: a forged send or receipt can still become that request (SECURITY.md "Known limits").
 */
const firstSentAt = (b: Bundle) => {
  const t = b.requests[0]?.s.at
  return typeof t === 'number' && Number.isFinite(t) ? t : 0
}

/** A session's name as the panes draw it, or undefined (folder and tag then). */
type NameOf = (session: string) => string | undefined

/** The times, the answering session's tag and name, and the first request the panes draw for a bundle. */
const timesOf = (b: Bundle, nameOf: NameOf) => {
  const name = nameOf(b.answerer)
  return { askedAt: firstSentAt(b), answeredAt: b.lastAnswerAt, sessionTag: tagOf(b.answerer), inferred: b.inferred, ...(name ? { sessionName: name } : {}), ...requestOf(b) }
}

/** A running review's row: its flag, or (values written before the flag) its note. */
export const isRunningRow = (c: CandidateRow): boolean => c.running === true || c.note === '검토 중'

/** Every rev: in the ledger, by bundleKey (the newest per key). */
export async function readRevs($: $): Promise<Map<string, RevEntry>> {
  const out = new Map<string, RevEntry>()
  for (const k of await storeKeys($)) {
    if (!k.startsWith(REV)) continue
    const r = parseRev(await storeGet($, k))
    if (!r) continue
    const have = out.get(r.bundleKey)
    if (!have || have.startedAt < r.startedAt) out.set(r.bundleKey, r)
  }
  return out
}

export async function rowsFor($: $, session: string, msgs: Msg[], now: number): Promise<{ rows: Row[]; computed: ReturnType<typeof computeBundles> }> {
  const computed = computeBundles(msgs, session)
  const revs = await readRevs($)
  const rows: Row[] = []
  for (const b of computed.bundles) {
    if (b.answers.length === 0) continue
    const fp = await fingerprint(b)
    const rev = revs.get(b.bundleKey)
    // This session's own copy outranks the ledger for its own reviews.
    const own = Object.values(mem.reviews).find(r => isFull(r) && r.bundleKey === b.bundleKey && (r.status === 'starting' || r.status === 'running'))
    let status: Status = 'none'
    if (own && isLive(own as { status: string; startedAt: number }, now)) status = 'running'
    else if (rev) {
      if (rev.status === 'starting' || rev.status === 'running') status = isLive(rev, now) ? 'running' : 'stale'
      else if (rev.status === 'failed') status = 'failed'
      else status = rev.fingerprint === fp ? 'done' : 'done-new'
    }
    rows.push(rev ? { bundle: b, status, rev, fp } : { bundle: b, status, fp })
  }
  return { rows, computed }
}

/** A bundle `run` could start: never reviewed, failed, timed out, or reviewed before a newer answer. */
export const reviewable = (s: Status): boolean => s === 'none' || s === 'failed' || s === 'stale' || s === 'done-new'

export type Built = { brief: BriefView; shown: ShownItem[] }

/** Builds the brief pane value and the list a later /debrief run may start from. */
export async function buildBrief($: $, session: string, askerRoot: string, now: number, listId: string): Promise<Built> {
  const msgs = await readMsgs($)
  const { rows, computed } = await rowsFor($, session, msgs, now)
  const nameOf = namer(sessionNames(computed.links), tagOf)
  const peerName = (b: Bundle) => lastName(b.answers.find(a => a.s)?.s?.cwd ?? b.requests[0]?.r.cwd)
  const candidates: { row: CandidateRow; item?: ShownItem }[] = []
  const NOTE: Partial<Record<Status, LabelCode>> = { stale: '시간 지남 (실패)', failed: '실패', 'done-new': '검토 끝 (그 뒤 새 답 있음)' }
  const runningRows: CandidateRow[] = []
  for (const r of rows.filter(x => x.status === 'running')) {
    const t = await resolveTarget($, r.bundle, askerRoot)
    const own = Object.values(mem.reviews).find(x => isFull(x) && x.bundleKey === r.bundle.bundleKey) as { startedAt?: number } | undefined
    const startedAt = own?.startedAt ?? r.rev?.startedAt
    const row: CandidateRow = { bundleKey: r.bundle.bundleKey, peer: peerName(r.bundle), target: t.ok ? t.target : '', note: '검토 중' satisfies LabelCode, willRun: false, running: true, ...timesOf(r.bundle, nameOf) }
    if (typeof startedAt === 'number') row.startedAt = startedAt
    runningRows.push(row)
  }
  for (const r of rows.filter(x => reviewable(x.status))) {
    const t = await resolveTarget($, r.bundle, askerRoot)
    const note = NOTE[r.status]
    const row: CandidateRow = t.ok
      ? { bundleKey: r.bundle.bundleKey, peer: peerName(r.bundle), target: t.target, willRun: false, ...timesOf(r.bundle, nameOf) }
      : { bundleKey: r.bundle.bundleKey, peer: peerName(r.bundle), target: '', refusal: t.refusal, willRun: false, ...timesOf(r.bundle, nameOf) }
    if (note) row.note = note
    candidates.push(t.ok ? { row, item: { bundleKey: r.bundle.bundleKey, target: t.target, fingerprint: r.fp, lastAnswerAt: r.bundle.lastAnswerAt } } : { row })
  }
  const startable = candidates.filter(c => c.item).sort((a, b) => a.item!.lastAnswerAt - b.item!.lastAnswerAt)
  for (const c of startable.slice(0, 5)) c.row.willRun = true
  const ordered = [...startable.slice(0, 5), ...candidates.filter(c => !c.row.willRun)]
  const toLine = (b: Bundle, v: { claim: string; evidence: string; reason: string }): BriefLine => ({ session: peerName(b), claim: v.claim, evidence: v.evidence, reason: v.reason })
  const doneRows: BriefRow[] = rows
    .filter(r => r.status === 'done' || r.status === 'done-new')
    .map(r => {
      const vs = r.rev?.verdicts ?? []
      const row: BriefRow = {
        peer: peerName(r.bundle),
        status: (r.status === 'done-new' ? '검토 끝 (그 뒤 새 답 있음)' : '검토 끝') satisfies LabelCode,
        partial: r.rev?.partial === true,
        overflow: r.rev?.overflow === true,
        confirmed: vs.filter(v => v.verdict === 'confirmed').map(v => toLine(r.bundle, v)),
        needsCheck: vs.filter(v => v.verdict === 'needs-check').map(v => toLine(r.bundle, v)),
        dismissed: vs.filter(v => v.verdict === 'dismissed').map(v => toLine(r.bundle, v)),
        ...timesOf(r.bundle, nameOf),
      }
      if (typeof r.rev?.finishedAt === 'number') row.reviewedAt = r.rev.finishedAt
      return row
    })
  const brief: BriefView = {
    at: now,
    done: rows.filter(r => r.status === 'done' || r.status === 'done-new').length,
    running: rows.filter(r => r.status === 'running').length,
    remaining: startable.length,
    refused: candidates.length - startable.length,
    rows: doneRows,
    candidates: [...ordered.map(c => c.row), ...runningRows],
    listId,
  }
  return { brief, shown: startable.map(c => c.item!) }
}

/** The map pane value: arrows of linked requests, answers, reviews, undelivered sends, inferred answers. */
/** `root` is this session's folder ($.session.root()), the value records are written with. */
export async function buildMap($: $, session: string, root: string, now: number, all: boolean): Promise<MapView> {
  const msgs = await readMsgs($)
  const askers = new Set(msgs.filter(m => m.kind === 'sent').map(m => m.session))
  const revs = await readRevs($)
  const edges: MapEdge[] = []
  const nameOf = new Map<string, string>()
  for (const m of msgs) if (m.cwd && !nameOf.has(m.session)) nameOf.set(m.session, lastName(m.cwd))
  const display = (s: string) => (s === session ? 'main' : (nameOf.get(s) ?? s.slice(0, 8)))
  let unlinked = 0
  const bundles: Bundle[] = []
  for (const asker of askers) {
    const c = computeBundles(msgs, asker)
    if (asker === session) unlinked = c.unlinked.length
    bundles.push(...c.bundles)
  }
  // A session that never sent is not among the askers; its unlinked count is still its own view's.
  if (all && !askers.has(session)) unlinked = computeBundles(msgs, session).unlinked.length
  // A reply sent with SendMessage is also a send of its own: seen from the session that wrote it, it opens a
  // bundle of its own, and what comes back looks like the answer to it. So each exchange is drawn once
  // (DESIGN.md §⑤ "한 대화는 한 번만 그린다"):
  //  1. this session's answered requests (the bundles /debrief reviews), then
  //  2. the other sessions' bundles, then
  //  3. this session's unanswered requests,
  // each in the order of its first send. A bundle with a rev: is always drawn (its review counts stay on the
  // map). Any other bundle is skipped when all its requests were drawn already, or when it has no answer and
  // all its requests are answers in some bundle (a reply seen from the side that sent it).
  const firstSent = firstSentAt
  const byTime = (x: Bundle, y: Bundle) => firstSent(x) - firstSent(y)
  const answerKeys = new Set<string>()
  for (const b of bundles) for (const a of b.answers) if (a.s) answerKeys.add(a.s.key)
  const own = bundles.filter(b => b.asker === session).sort(byTime)
  const ordered = [...own.filter(b => b.answers.length > 0), ...bundles.filter(b => b.asker !== session).sort(byTime), ...own.filter(b => b.answers.length === 0)]
  // "(이전)" is an earlier session ID of this session (DESIGN.md §② 6): another ID whose earliest record is in this
  // session's folder, whose records all come before this session's first record (none yet counts as later), and
  // that never exchanged a message with this session (an earlier ID of a session cannot talk to its later one).
  const folder = (p: string) => {
    const slashed = p.replace(/\\/g, '/')
    const s = slashed.replace(/\/+$/, '') || (slashed.startsWith('/') ? '/' : '')
    return /^[A-Za-z]:(\/|$)/.test(s) ? s.toLowerCase() : s
  }
  const talkedWith = new Set<string>()
  const links = computeLinks(msgs)
  const messageName = namer(sessionNames(links), tagOf)
  const linkedSent = new Set(links.map(l => l.s.key))
  for (const l of links) {
    if (l.s.session === session) talkedWith.add(l.r.session)
    if (l.r.session === session) talkedWith.add(l.s.session)
  }
  const here = folder(root)
  const earliest = new Map<string, { at: number; cwd: string }>()
  const lastAt = new Map<string, number>()
  for (const m of msgs) {
    lastAt.set(m.session, Math.max(lastAt.get(m.session) ?? -Infinity, m.at))
    const e = earliest.get(m.session)
    if (m.cwd && (!e || m.at < e.at)) earliest.set(m.session, { at: m.at, cwd: folder(m.cwd) })
  }
  const firstAt = msgs.filter(m => m.session === session).reduce((t, m) => Math.min(t, m.at), Infinity)
  const isEarlierSelf = (s: string) => s !== session && !talkedWith.has(s) && here !== '' && earliest.get(s)?.cwd === here && (lastAt.get(s) ?? Infinity) <= firstAt
  const drawn = new Set<string>()
  for (const b of ordered) {
    if (!revs.has(b.bundleKey) && b.requests.length > 0) {
      if (b.requests.every(l => drawn.has(l.s.key))) continue
      if (b.answers.length === 0 && b.requests.every(l => answerKeys.has(l.s.key))) continue
    }
    for (const l of b.requests) drawn.add(l.s.key)
    for (const a of b.answers) if (a.s) drawn.add(a.s.key)
    const rev = revs.get(b.bundleKey)
    let review: string | undefined
    if (rev?.verdicts) {
      const n = (k: string) => rev.verdicts!.filter(v => v.verdict === k).length
      review = `✅${n('confirmed')} ❓${n('needs-check')} ❌${n('dismissed')}`
    } else if (rev && (rev.status === 'starting' || rev.status === 'running')) review = (isLive(rev, now) ? '검토 중…' : '시간 지남 (실패)') satisfies LabelCode
    else if (rev?.status === 'failed') review = '실패' satisfies LabelCode
    const edge: MapEdge = {
      from: display(b.asker),
      to: display(b.answerer),
      sentAt: firstSent(b),
      undelivered: false,
      inferred: b.inferred,
      old: isEarlierSelf(b.asker),
      fromTag: tagOf(b.asker),
      toTag: tagOf(b.answerer),
      fromSelf: b.asker === session,
      toSelf: b.answerer === session,
    }
    const fromName = messageName(b.asker)
    const toName = messageName(b.answerer)
    if (fromName) edge.fromName = fromName
    if (toName) edge.toName = toName
    if (b.lastAnswerAt) edge.answeredAt = b.lastAnswerAt
    if (review) edge.review = review
    edges.push(edge)
  }
  for (const m of msgs) {
    // A send reported not delivered that still linked did arrive (§② 1): its exchange is drawn above.
    if (m.kind === 'sent' && m.delivery?.isDelivered === false && !linkedSent.has(m.key)) {
      const edge: MapEdge = { from: display(m.session), to: asName(m.toName) ?? '?', sentAt: m.at, undelivered: true, inferred: false, old: isEarlierSelf(m.session), fromTag: tagOf(m.session), fromSelf: m.session === session }
      const fromName = messageName(m.session)
      if (fromName) edge.fromName = fromName
      edges.push(edge)
    }
  }
  edges.sort((a, b) => a.sentAt - b.sentAt)
  const view: MapView = { at: now, sessions: new Set(msgs.map(m => m.session)).size, edges, selfTag: tagOf(session) }
  const selfName = messageName(session)
  if (selfName) view.selfName = selfName
  if (all) view.unlinked = unlinked
  return view
}
