// "폴더 안 읽기 대신 허락" (DESIGN.md §③): a pure function over the call and core's verdict.
// Only the one ask "not granted yet" for a read inside the folder becomes allow; anything else stays.

export type Core = {
  decision: 'allow' | 'ask' | 'deny'
  reason?: string
  rule?: string
  hook?: string
  setting?: string
  plugin?: string
  ceiling?: unknown
}

export type CallFacts = {
  isRefuter: boolean
  /** The target folder is known and the call passed the guard. */
  guardPassed: boolean
  tool: string
  isReadOnly: boolean
  ceiling: unknown
  approver: unknown
  /** `file_path` (Read) or `path` (Grep, Glob) of the call. */
  path: string | undefined
}

const PREFIX = 'Claude requested permissions to read from '
const SUFFIX = ", but you haven't granted it yet."

const fold = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()

/** Returns 'allow' only when every condition holds; otherwise null (keep core's verdict). */
export function permit(f: CallFacts, core: Core): 'allow' | null {
  if (!f.isRefuter || !f.guardPassed) return null
  if (f.tool !== 'Read' && f.tool !== 'Grep' && f.tool !== 'Glob') return null
  if (!f.isReadOnly) return null
  if (f.ceiling !== undefined) return null
  if (f.approver !== 'person') return null
  if (core.decision !== 'ask') return null
  // From 2.1.325 core's verdict may carry the ceiling its own check found even when the question has none.
  if (core.ceiling !== undefined) return null
  if (core.rule || core.setting || core.hook || core.plugin) return null
  const reason = core.reason
  if (typeof reason !== 'string' || !reason.startsWith(PREFIX) || !reason.endsWith(SUFFIX)) return null
  const named = reason.slice(PREFIX.length, reason.length - SUFFIX.length)
  if (typeof f.path !== 'string' || named.length === 0) return null
  return fold(named) === fold(f.path) ? 'allow' : null
}
