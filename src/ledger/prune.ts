// One cleanup function, called from four places (DESIGN.md §② "상한 집행"):
// after a record hook's next(e), at session.start, at /debrief, and before /debrief run writes rev:.
import type { EngineInterface } from 'claude-code'

import { CAPS, KEEP_MS, MSG, REF, REV, isLive, msgKeyTime, parseRef, parseRev } from './entries'
import { storeDelete, storeGet, storeKeys, storeSet } from './store'

type $ = EngineInterface

/** An entry stamped later than this ahead of now was not written by a clock on this machine: it goes. */
const FUTURE_SLACK = 60_000

export type PruneResult = {
  deleted: number
  /** How many new rev: entries fit after this cleanup (only meaningful with revReserve). */
  revRoom: number
}

/**
 * Deletes what is over a cap or older than 14 days, oldest first, whichever session wrote it.
 * A rev: whose review is still live (starting < 2 min, running < 30 min) is never deleted here.
 * `revReserve` is k at /debrief run: room is made so that 50 − k remain.
 */
export async function prune($: $, now: number, revReserve = 0): Promise<PruneResult> {
  let deleted = 0
  const del = async (key: string) => {
    await storeDelete($, key)
    deleted++
  }
  const keys = await storeKeys($)

  // msg: by the time in its key.
  const msgs = keys
    .filter(k => k.startsWith(MSG))
    .map(k => ({ key: k, at: msgKeyTime(k) }))
    .sort((a, b) => (a.at || 0) - (b.at || 0))
  const keptMsgs = new Set<string>()
  // Invalid, expired and future-stamped keys go first; the cap then counts what is left.
  const valid: typeof msgs = []
  for (const m of msgs) {
    if (!Number.isFinite(m.at) || now - m.at > KEEP_MS || m.at > now + FUTURE_SLACK) await del(m.key)
    else valid.push(m)
  }
  const msgOverflow = Math.max(0, valid.length - CAPS.msg)
  for (const [i, m] of valid.entries()) {
    if (i < msgOverflow) await del(m.key)
    else keptMsgs.add(m.key)
  }

  // rev: by startedAt; live ones stay.
  const revKeys = keys.filter(k => k.startsWith(REV))
  const revs: { key: string; at: number; live: boolean; firstSent: string }[] = []
  for (const key of revKeys) {
    const rev = parseRev(await storeGet($, key))
    if (!rev) {
      await del(key)
      continue
    }
    revs.push({ key, at: rev.startedAt, live: isLive(rev, now), firstSent: rev.bundleKey.split('|')[2] ?? '' })
  }
  revs.sort((a, b) => a.at - b.at)
  const keptRevs: typeof revs = []
  for (const r of revs) {
    const orphan = !keptMsgs.has(r.firstSent)
    if (!r.live && (now - r.at > KEEP_MS || r.at > now + FUTURE_SLACK || orphan)) await del(r.key)
    else keptRevs.push(r)
  }
  const revTarget = Math.max(0, CAPS.rev - revReserve)
  let revCount = keptRevs.length
  for (const r of keptRevs) {
    if (revCount <= revTarget) break
    if (r.live) continue
    await del(r.key)
    revCount--
  }

  // ref: only the 1000 cap, by `at`. Values are read only when over the cap.
  const refKeys = keys.filter(k => k.startsWith(REF))
  if (refKeys.length > CAPS.ref) {
    const refs: { key: string; at: number }[] = []
    for (const key of refKeys) refs.push({ key, at: parseRef(await storeGet($, key))?.at ?? 0 })
    refs.sort((a, b) => a.at - b.at)
    for (const r of refs.slice(0, refs.length - CAPS.ref)) await del(r.key)
  }

  return { deleted, revRoom: Math.max(0, CAPS.rev - revCount) }
}
