// The session's own record of reviews (DESIGN.md §③ "돌고 있는 검토의 정본은 이 세션의 $.state 다").
// Hooks read the module copies below; every change is made to the copy first, then written to
// $.state through one promise chain so writes land in order.
import type { EngineInterface } from 'claude-code'

import type { FinishedReview, InboundEntry, RefuterId, Review } from '../../types'
import { ID_SHAPE, REF, REV, STALE, isLive, parseRev } from '../ledger/entries'
import { retry, storeDelete, storeGet, storeKeys, storeSet, warnOnce } from '../ledger/store'
import { shortField } from '../ledger/text'

type $ = EngineInterface

const S_REVIEWS = { plugin: 'agent-debrief', key: 'reviews' } as const
const S_REFUTERS = { plugin: 'agent-debrief', key: 'refuterIds' } as const
const S_INBOUND = { plugin: 'agent-debrief', key: 'inbound' } as const

export type AnyReview = Review | FinishedReview

export const isFull = (r: AnyReview): r is Review => 'target' in r && typeof (r as Review).target === 'string'

/** Module copies. A reload starts these over; the first hook reads $.state back in. */
export const mem = {
  loaded: false,
  loading: null as Promise<boolean> | null,
  reviews: {} as Record<string, AnyReview>,
  refuterIds: [] as RefuterId[],
  inbound: [] as InboundEntry[],
  inboundSeq: 0,
  sessionId: null as string | null,
  /** Agent ids the ledger names (ref: keys, rev: agentId); read at start, reload and session change. */
  ledgerIds: new Set<string>(),
  ledgerLoaded: false,
  /** Ledger ids that agent.list showed as the refuter type: usable in text scans. */
  confirmed: new Map<string, string | undefined>(),
  /** Peer texts let through prompt.submit recently (20), for session.append. */
  passed: [] as string[],
  /** tool_use_id of recent ListAgents calls in the main conversation (50). */
  listAgentsIds: [] as string[],
  /** A main-conversation turn is running (turn.start without agentId, until its turn.complete). */
  mainTurnOpen: false,
  mainTurnEndedAt: 0,
  /** Recent main turns: when each started and ended (0 while running). */
  turns: [] as { startedAt: number; endedAt: number }[],
  /** The shown-list id whose rows a ui.render hook really drew, and where. */
  drawnListId: null as string | null,
  drawnSurface: null as string | null,
  warnedList: false,
}

let chain: Promise<unknown> = Promise.resolve()

/** Writes the named copies to $.state in order. Failures are swallowed: the copy stays the guard's truth. */
export function persist($: $, which: readonly ('reviews' | 'refuterIds' | 'inbound')[]): Promise<void> {
  const next = chain.then(async () => {
    for (const w of which) {
      try {
        if (w === 'reviews') await $.state.set(S_REVIEWS, JSON.parse(JSON.stringify(mem.reviews)))
        else if (w === 'refuterIds') await $.state.set(S_REFUTERS, JSON.parse(JSON.stringify(mem.refuterIds)))
        else await $.state.set(S_INBOUND, JSON.parse(JSON.stringify(mem.inbound)))
      } catch {
        // The module copy is still right for this process; the next write retries the value.
      }
    }
  })
  chain = next.catch(() => {})
  return next.then(() => {})
}

function mergeReviews(into: Record<string, AnyReview>, from: unknown): void {
  if (typeof from !== 'object' || from === null) return
  for (const [id, r] of Object.entries(from as Record<string, AnyReview>)) {
    if (!(id in into) && typeof r === 'object' && r !== null && typeof r.status === 'string') into[id] = r
  }
}

function mergeRefuters(into: RefuterId[], from: unknown): void {
  if (!Array.isArray(from)) return
  for (const r of from as RefuterId[]) {
    if (typeof r?.id !== 'string') continue
    const have = into.find(x => x.id === r.id)
    if (!have) into.push({ ...r })
    else {
      if (!have.name && r.name) have.name = r.name
      if (!have.ref && r.ref) have.ref = r.ref
    }
  }
}

async function readState($: $): Promise<boolean> {
  try {
    const [rv, rf, ib] = await Promise.all([$.state.get(S_REVIEWS), $.state.get(S_REFUTERS), $.state.get(S_INBOUND)])
    mergeReviews(mem.reviews, rv.value)
    mergeRefuters(mem.refuterIds, rf.value)
    if (Array.isArray(ib.value)) {
      for (const x of ib.value as InboundEntry[]) {
        if (typeof x?.text === 'string' && typeof x.n === 'number' && !mem.inbound.some(y => y.n === x.n)) mem.inbound.push(x)
      }
      mem.inboundSeq = Math.max(mem.inboundSeq, ...mem.inbound.map(x => x.n + 1))
    }
    return true
  } catch {
    return false
  }
}

/** Reads $.state into the copies once per module life (merging, never shrinking). False when it failed. */
export async function ensureLoaded($: $): Promise<boolean> {
  if (mem.loaded) return true
  if (!mem.loading) {
    mem.loading = readState($).then(ok => {
      mem.loaded = ok
      mem.loading = null
      return ok
    })
  }
  return mem.loading
}

/** Reads the ledger's refuter ids: every ref: key, and every rev: agentId. */
export async function loadLedgerIds($: $): Promise<boolean> {
  try {
    const keys = await storeKeys($)
    const ids = new Set<string>()
    for (const k of keys) {
      if (k.startsWith(REF)) {
        const id = k.slice(REF.length)
        if (ID_SHAPE.test(id)) ids.add(id)
      } else if (k.startsWith(REV)) {
        const rev = parseRev(await storeGet($, k))
        if (rev?.agentId) ids.add(rev.agentId)
      }
    }
    mem.ledgerIds = ids
    mem.ledgerLoaded = true
    return true
  } catch {
    mem.ledgerLoaded = false
    warnOnce($, '기록부의 검토자 id 읽기')
    return false
  }
}

/**
 * Notices a new session id (/clear, resume in the same process: no session.start follows).
 * The copies are kept and merged with what $.state holds; the ledger ids are read again.
 */
export async function checkSession($: $): Promise<void> {
  let id: string
  try {
    id = await $.session.id()
  } catch {
    return
  }
  if (mem.sessionId === id) return
  const first = mem.sessionId === null
  mem.sessionId = id
  if (!first) {
    await readState($)
    mem.ledgerLoaded = false
  }
  if (!mem.ledgerLoaded) await loadLedgerIds($)
}

/** Marks this session's reviews that outlived their limit as failed. Returns ids changed. */
export function expireStale(now: number): string[] {
  const changed: string[] = []
  for (const [id, r] of Object.entries(mem.reviews)) {
    if ((r.status === 'starting' || r.status === 'running') && isFull(r) && !isLive(r, now)) {
      r.status = 'failed'
      r.finishedAt = now
      changed.push(id)
    }
  }
  return changed
}

export function isStarting(now: number): boolean {
  return Object.values(mem.reviews).some(r => r.status === 'starting' && !r.agentId && isFull(r) && now - r.startedAt < STALE.starting)
}

// ---- rev: writes, one chain per review id (the store has no compare-and-set) ----
const revChains = new Map<string, Promise<unknown>>()

/** Applies `fn` to this session's own rev:<id> and writes it back, in order per id. */
export function updateRev($: $, id: string, fn: (cur: Record<string, unknown> | null) => Record<string, unknown> | null): Promise<boolean> {
  const prev = revChains.get(id) ?? Promise.resolve()
  const next = prev.then(async () => {
    const raw = await storeGet($, REV + id)
    const cur = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : null
    const out = fn(cur)
    if (out) await storeSet($, REV + id, out)
    return true
  })
  revChains.set(
    id,
    next.catch(() => false),
  )
  return next.then(
    () => true,
    () => false,
  )
}

/** Writes ref:<agentId> (its own key per id, so sessions writing at once do not clash). */
export async function writeRef($: $, agentId: string, name?: string): Promise<boolean> {
  try {
    const session = mem.sessionId ?? (await $.session.id())
    const value: Record<string, unknown> = { at: await $.clock.now(), session }
    if (name) value.name = shortField(name, 64)
    await retry($, () => $.store.set(REF + agentId, value))
    return true
  } catch {
    warnOnce($, '검토자 id 기록')
    return false
  }
}

/** Records an agent id (and name) as a refuter in the copies and $.state. */
export function addRefuter($: $, id: string, name?: string, write = true): void {
  const have = mem.refuterIds.find(r => r.id === id)
  if (have) {
    if (name && !have.name) have.name = shortField(name, 64)
  } else {
    mem.refuterIds.push(name ? { id, name: shortField(name, 64) } : { id })
  }
  if (write) void persist($, ['refuterIds'])
}

/** Test hook: a fresh module life. */
export function resetMem(): void {
  mem.loaded = false
  mem.loading = null
  mem.reviews = {}
  mem.refuterIds = []
  mem.inbound = []
  mem.inboundSeq = 0
  mem.sessionId = null
  mem.ledgerIds = new Set()
  mem.ledgerLoaded = false
  mem.confirmed = new Map()
  mem.passed = []
  mem.listAgentsIds = []
  mem.mainTurnOpen = false
  mem.mainTurnEndedAt = 0
  mem.turns = []
  mem.drawnListId = null
  mem.drawnSurface = null
  mem.warnedList = false
  chain = Promise.resolve()
  revChains.clear()
}
