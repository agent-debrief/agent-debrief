// Every $.store call goes through here: refused writes are retried
// (DESIGN.md §② "거절되면 다시 시도": 20·40·80·160 ms, at most 4 retries).
import type { EngineInterface } from 'claude-code'
import { type LabelCode, label, tf } from '../i18n'

type $ = EngineInterface

const DELAYS = [20, 40, 80, 160] as const

/** The session ids a warning was shown for: one warning per session. */
const warnedFor = new Set<string | null>()

/** Runs `op`, retrying a rejection up to four times. Never compares error text. */
export async function retry<T>($: $, op: () => Promise<T>): Promise<T> {
  let last: unknown
  for (let attempt = 0; attempt <= DELAYS.length; attempt++) {
    try {
      return await op()
    } catch (err) {
      last = err
      const wait = DELAYS[attempt]
      if (wait === undefined) break
      await $.clock.sleep(wait)
    }
  }
  throw last
}

/** One status warning per session id; later failures in that session stay silent. */
export function warnOnce($: $, why: LabelCode): void {
  const show = (id: string | null) => {
    if (warnedFor.has(id)) return
    warnedFor.add(id)
    try {
      $.ui.status(tf('recordFailed', label(why)))
    } catch {
      // The warning is best effort; the message flow never depends on it.
    }
  }
  let id: Promise<string> | undefined
  try {
    id = $.session.id()
  } catch {
    id = undefined
  }
  if (!id) show(null)
  else void id.then(show, () => show(null))
}

export function storeGet($: $, key: string): Promise<unknown> {
  return retry($, () => $.store.get(key))
}
export function storeSet($: $, key: string, value: unknown): Promise<void> {
  return retry($, () => $.store.set(key, value))
}
export function storeDelete($: $, key: string): Promise<void> {
  return retry($, () => $.store.delete(key))
}
export function storeKeys($: $): Promise<string[]> {
  return retry($, () => $.store.keys())
}

/** Test hook: lets a test start from a fresh module state. */
export function resetWarned(): void {
  warnedFor.clear()
}
