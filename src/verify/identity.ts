// "검토자 알아보기" (DESIGN.md §③): one function every guard hook uses.
// The ledger can only make a call look MORE like a refuter's; it never lifts a refusal.
import type { AgentInfo, EngineInterface } from 'claude-code'

import { REV, isLive } from '../ledger/entries'
import { storeGet } from '../ledger/store'
import { updateRev } from './state'
import { addRefuter, checkSession, ensureLoaded, expireStale, isFull, isStarting, loadLedgerIds, mem, persist, writeRef } from './state'
import { statusWarning } from '../brief/status'

type $ = EngineInterface

export const REFUTER_TYPE = 'agent-debrief:refuter'
export const PLUGIN = 'agent-debrief'
const DESC = /^agent-debrief review ([a-z0-9]{12})$/

export type Who =
  /** No agentId: the main conversation. */
  | { kind: 'main' }
  /** A live refuter of this session: the guard applies. */
  | { kind: 'refuter'; reviewId: string }
  /** A refuter whose review ended, or one this plugin cannot place: every call is refused. */
  | { kind: 'refuter-ended' }
  /** Some other agent loop: left alone. `listed` when agent.list named it with another type. */
  | { kind: 'other'; listed: boolean }
  /** Could not tell (a read failed, or a refuter may be starting): every call is refused. */
  | { kind: 'unknown' }

let listWarned = false

/** True when rev:<id> in the ledger says done or failed; a read failure counts as not ended (the copy decides). */
async function ledgerEnded($: $, rid: string): Promise<boolean> {
  try {
    const v = (await storeGet($, REV + rid)) as { status?: unknown } | undefined
    return v?.status === 'done' || v?.status === 'failed'
  } catch {
    return false
  }
}

function warnList($: $): void {
  if (listWarned) return
  listWarned = true
  // Best effort: statusWarning never throws.
  statusWarning($, 'listFailed')
}

/** Fails closed: an exception means "unknown". */
export async function listAgents($: $): Promise<AgentInfo[] | null> {
  try {
    return await $.agent.list()
  } catch {
    warnList($)
    return null
  }
}

/** Expires stale reviews of this session before any decision that reads their status. */
export async function tick($: $): Promise<number> {
  await ensureLoaded($)
  await checkSession($)
  const now = await $.clock.now()
  const changed = expireStale(now)
  if (changed.length > 0) {
    void persist($, ['reviews'])
    for (const id of changed) {
      const r = mem.reviews[id]
      const extra = r && isFull(r) ? { calls: r.calls, denied: { count: r.denied.count, reasons: r.denied.reasons.slice(-20) } } : {}
      void updateRev($, id, cur => (cur && (cur.status === 'starting' || cur.status === 'running') ? { ...cur, ...extra, status: 'failed', finishedAt: now, failure: '시간 지남' } : null))
    }
  }
  return now
}

function reviewOf(agentId: string): [string, ReturnType<() => (typeof mem.reviews)[string]>] | null {
  for (const [id, r] of Object.entries(mem.reviews)) if (r.agentId === agentId) return [id, r]
  return null
}

/** Records what agent.list told us about a refuter found by its description (step 4). */
function adopt($: $, agentId: string, reviewId: string, name: string | undefined): void {
  addRefuter($, agentId, name)
  const r = mem.reviews[reviewId]
  if (r && !r.agentId) {
    r.agentId = agentId
    if (r.status === 'starting') r.status = 'running'
    void persist($, ['reviews'])
    void updateRev($, reviewId, cur => {
      if (!cur) return null
      const out: Record<string, unknown> = { ...cur, agentId }
      if (cur.status === 'starting') out.status = 'running'
      return out
    })
  }
  void writeRef($, agentId, name)
}

/**
 * Who made a call. Steps 1–4 of the design; any failure → unknown (the caller denies).
 * `allowList` false is used where the caller must not wait on agent.list (none today).
 */
export async function identify($: $, agentId: string | undefined): Promise<Who> {
  if (agentId === undefined) {
    // The main conversation is never refused here, but its checks read the copies: load them first.
    await ensureLoaded($)
    return { kind: 'main' }
  }
  if (!(await ensureLoaded($))) return { kind: 'unknown' }
  await checkSession($)
  const now = await tick($)

  // 1. one of this session's reviews
  const own = reviewOf(agentId)
  if (own) {
    const [rid, r] = own
    if (!((r.status === 'starting' || r.status === 'running') && isFull(r) && isLive(r, now))) return { kind: 'refuter-ended' }
    // The ledger only adds refusals: an ended rev: ends the review here too.
    if (await ledgerEnded($, rid)) return { kind: 'refuter-ended' }
    return { kind: 'refuter', reviewId: rid }
  }
  // 2. a refuter this session spawned, or one the ledger names
  if (mem.refuterIds.some(r => r.id === agentId)) return { kind: 'refuter-ended' }
  if (!mem.ledgerLoaded && !(await loadLedgerIds($))) return { kind: 'unknown' }
  const list = await listAgents($)
  if (mem.ledgerIds.has(agentId)) {
    if (!list) return { kind: 'unknown' }
    const info = list.find(a => a.id === agentId)
    if (!info || info.type === REFUTER_TYPE) {
      if (info) mem.confirmed.set(agentId, info.name)
      return { kind: 'refuter-ended' }
    }
    return { kind: 'other', listed: true }
  }
  // 3. agent.list
  if (!list) return { kind: 'unknown' }
  const info = list.find(a => a.id === agentId)
  if (!info) return isStarting(now) ? { kind: 'unknown' } : { kind: 'other', listed: false }
  if (info.type !== REFUTER_TYPE) return { kind: 'other', listed: true }
  // 4. the refuter type: found by its description, spawned by this plugin
  const m = DESC.exec(info.description ?? '')
  const rid = m?.[1]
  const r = rid ? mem.reviews[rid] : undefined
  if (rid && r && info.spawnedBy === PLUGIN && (!r.agentId || r.agentId === agentId)) {
    adopt($, agentId, rid, info.name)
    const live = (r.status === 'starting' || r.status === 'running') && isFull(r) && isLive(r, now)
    return live ? { kind: 'refuter', reviewId: rid } : { kind: 'refuter-ended' }
  }
  mem.confirmed.set(agentId, info.name)
  return { kind: 'refuter-ended' }
}

/**
 * For a .catch handler (1 s budget): the copies, then one agent.list call. No ledger read, no retry wait.
 * Anything it cannot place is unknown (the caller refuses).
 */
export async function identifyInHandler($: $, agentId: string | undefined): Promise<Who> {
  if (agentId === undefined) return { kind: 'main' }
  // The engine clock may be what failed; the wall clock is good enough for the age checks here.
  const now = await $.clock.now().catch(() => Date.now())
  const fromCopies = identifyFromCopies(agentId, now)
  if (fromCopies.kind !== 'unknown' || !mem.loaded) return fromCopies
  let list: AgentInfo[] | null
  try {
    list = await $.agent.list()
  } catch {
    return { kind: 'unknown' }
  }
  const info = list.find(a => a.id === agentId)
  if (info && info.type !== REFUTER_TYPE && !isStarting(now)) return { kind: 'other', listed: true }
  return { kind: 'unknown' }
}

/** Synchronous identification from the module copies only (for .catch handlers). */
export function identifyFromCopies(agentId: string | undefined, now: number): Who {
  if (agentId === undefined) return { kind: 'main' }
  if (!mem.loaded) return { kind: 'unknown' }
  const own = reviewOf(agentId)
  if (own) {
    const [rid, r] = own
    return (r.status === 'starting' || r.status === 'running') && isFull(r) && isLive(r, now) ? { kind: 'refuter', reviewId: rid } : { kind: 'refuter-ended' }
  }
  if (mem.refuterIds.some(r => r.id === agentId) || mem.ledgerIds.has(agentId) || mem.confirmed.has(agentId)) return { kind: 'refuter-ended' }
  return { kind: 'unknown' }
}

/** Ids and names usable in text scans: refuterIds plus ledger ids agent.list confirmed (never ledger-only ids). */
export function scanIds(): { ids: string[]; names: string[]; refs: string[] } {
  const ids = new Set<string>()
  const names = new Set<string>()
  const refs = new Set<string>()
  for (const r of mem.refuterIds) {
    ids.add(r.id)
    if (r.name) names.add(r.name)
    if (r.ref) refs.add(r.ref)
  }
  for (const [id, name] of mem.confirmed) {
    ids.add(id)
    if (name) names.add(name)
  }
  for (const r of Object.values(mem.reviews)) if (r.agentId) ids.add(r.agentId)
  return { ids: [...ids], names: [...names], refs: [...refs] }
}

/** Whether an id (from a prompt head like <agent-message from="id">) is a refuter, ledger ids included. */
export async function isRefuterId($: $, id: string): Promise<boolean> {
  const who = await identify($, id)
  return who.kind === 'refuter' || who.kind === 'refuter-ended' || who.kind === 'unknown'
}

export function resetIdentity(): void {
  listWarned = false
}
