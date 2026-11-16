// The review window and the inbound list (DESIGN.md §③ "검토 창", "받은 글과 같은 글").
import type { EngineInterface } from 'claude-code'

import { normalize, LIMITS } from '../ledger/text'
import { isFull, mem, persist } from '../verify/state'
import { isLive } from '../ledger/entries'

type $ = EngineInterface

export const WINDOW_MS = 10 * 60_000
export const AFTER_TURN_MS = 60_000
const MAX_INBOUND = 50
const MAX_PASSED = 20

export const turn = { startedAt: 0 }

/** True while a review is live, and until 10 minutes after the last one finished (longer if a main turn runs then). */
export function windowOpen(now: number, copiesKnown = true): boolean {
  if (!copiesKnown) return true
  let lastFin = 0
  for (const r of Object.values(mem.reviews)) {
    if ((r.status === 'starting' || r.status === 'running') && isFull(r) && isLive(r, now)) return true
    if (r.status === 'starting' || r.status === 'running') return true
    if (typeof r.finishedAt === 'number') lastFin = Math.max(lastFin, r.finishedAt)
  }
  if (lastFin === 0) return false
  const deadline = lastFin + WINDOW_MS
  if (now < deadline) return true
  // The main turn that was running at the deadline keeps the window open until a minute after it ends.
  const spanning = mem.turns.find(t => t.startedAt <= deadline && (t.endedAt === 0 || t.endedAt > deadline))
  if (!spanning) return false
  if (spanning.endedAt === 0) return true
  return now < spanning.endedAt + AFTER_TURN_MS
}

export const inboundText = (raw: string) => normalize(raw, LIMITS.inbound).text

/** Adds a provisional inbound entry before next(e); returns its number. */
export function addInbound($: $, raw: string): number {
  const n = mem.inboundSeq++
  mem.inbound.push({ n, text: inboundText(raw) })
  while (mem.inbound.length > MAX_INBOUND) mem.inbound.shift()
  void persist($, ['inbound'])
  return n
}

/** Replaces the entry's text with what was really queued, only while the entry is still there. */
export function settleInbound($: $, n: number, queued: string): void {
  const e = mem.inbound.find(x => x.n === n)
  if (!e) return
  const t = inboundText(queued)
  if (t !== e.text) {
    e.text = t
    void persist($, ['inbound'])
  }
}

/** Removes a provisional entry whose delivery was consumed beneath (it never reached the session). */
export function dropInbound($: $, n: number): void {
  const i = mem.inbound.findIndex(x => x.n === n)
  if (i < 0) return
  mem.inbound.splice(i, 1)
  void persist($, ['inbound'])
}

/** Takes one matching entry out (one pass only). True when it matched. */
export function takeInbound($: $, raw: string): boolean {
  const t = inboundText(raw)
  const i = mem.inbound.findIndex(x => x.text === t)
  if (i < 0) return false
  mem.inbound.splice(i, 1)
  mem.passed.push(t)
  while (mem.passed.length > MAX_PASSED) mem.passed.shift()
  void persist($, ['inbound'])
  return true
}

/** Whether a stored row's text ends with a peer text that was let through (session.append leaves it). */
export function isPassedRow(text: string): boolean {
  const t = inboundText(text)
  return mem.passed.some(p => p.length > 0 && t.endsWith(p) && t.length - p.length <= 80)
}
