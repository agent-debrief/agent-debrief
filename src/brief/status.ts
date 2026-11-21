// The status line under the prompt (DESIGN.md §④ "상태줄"): the engine keeps one per plugin. It holds the count of
// answers to review, which follows the brief's "to review" (a count only, as the notification: SECURITY.md "Short
// notifications"), and a ledger or agent-list warning, which stays for the session as before.
import type { EngineInterface } from 'claude-code'

import { label, t, tf } from '../i18n'

type $ = EngineInterface

const S_WARNING = { plugin: 'agent-debrief', key: 'statusWarning' } as const
/** The plugin's name at the head of every status text (src/i18n.ts); dropped from the count that follows a warning. */
const HEAD = 'agent-debrief: '

/** The ledger writes whose failure the status line names (warnOnce callers), each a stored code labelled when drawn. */
export const WARN_CODES = ['보내기 기록', '전달 결과 기록', '정리 실패', '받기 기록', '기록부의 검토자 id 읽기', '검토자 id 기록'] as const
export type WarnCode = (typeof WARN_CODES)[number]
/** Which warning: a ledger write's code (recordFailed) or `listFailed`. Kept as the code, drawn in the shown language. */
export type WarningCode = WarnCode | 'listFailed'
const isWarningCode = (v: unknown): v is WarningCode => v === 'listFailed' || (WARN_CODES as readonly unknown[]).includes(v)
let warning: WarningCode | undefined
let count = 0
/** What this module last handed to the engine; null before its first call (then the line is always sent). */
let shown: string | undefined | null = null
/** The warning was read back from $.state (it outlives a reload of this module; the engine's line may too). */
let restored = false
/** The kept warning could not be read back (then a first clear is not sent). */
let unsure = false

/** Tests start each case from an empty status line. */
export function resetStatus(): void {
  warning = undefined
  count = 0
  shown = null
  restored = false
  unsure = false
}

/**
 * Once per module: the warning an earlier module of this session showed, so a count drawn after a reload never
 * replaces it. A newer warning shown meanwhile wins. A read that fails leaves the line as this module knows it.
 */
export async function restoreStatus($: $): Promise<void> {
  if (restored) return
  restored = true
  try {
    const v = (await $.state.get(S_WARNING)).value
    // Only one of the plugin's own warning codes (only this plugin writes its $.state, but an older module may have
    // written another value), and the line is fixed text.
    if (warning === undefined && isWarningCode(v)) warning = v
  } catch {
    // The earlier module's warning cannot be known: a clear sent now could erase it from the screen.
    unsure = true
  }
}

/** A warning that stays (a ledger write or the agent list failed); the count, when there is one, goes after it. */
export function statusWarning($: $, code: WarningCode): void {
  warning = code
  draw($)
  try {
    void $.state.set(S_WARNING, code).catch(() => {})
  } catch {
    // Best effort: the line on screen already says it.
  }
}

/** The number of answers that can start a review now; 0 takes the count off the line. */
export function statusCount($: $, n: number): void {
  count = Math.max(0, Math.floor(n))
  draw($)
}

/** The warning's text in the shown language. */
const warningText = (w: WarningCode) => (w === 'listFailed' ? t('listFailed') : tf('recordFailed', label(w)))

function draw($: $): void {
  // The warning first: it can say why the person's own subagent calls are refused, so a narrow line must not cut
  // it off; the count, which the notification and the brief also show, goes after it without the plugin's name.
  const full = count > 0 ? tf('statusToReview', count) : undefined
  const short = full?.startsWith(HEAD) ? full.slice(HEAD.length) : full
  const w = warning === undefined ? undefined : warningText(warning)
  const text = w !== undefined ? (short ? `${w} · ${short}` : w) : full
  if (text === shown) return
  // A first clear while the kept warning could not be read is left unsent (the line may still hold that warning).
  if (text === undefined && shown === null && unsure) return
  shown = text
  try {
    $.ui.status(text)
  } catch {
    // Best effort: nothing depends on the line.
  }
}
