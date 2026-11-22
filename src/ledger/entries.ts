// Ledger keys and entry shapes (DESIGN.md §② "키", "항목").
import { LIMITS, MASK, cleanChars, pathField } from './text'
// Anything read back from the ledger is untrusted: parse* functions check every field.

export type Delivery = { isDelivered: boolean; reason?: string }

export type MsgEntry = {
  id: string
  at: number
  kind: 'sent' | 'received'
  session: string
  cwd: string | null
  toName?: string
  text: string
  truncated: boolean
  delivery?: Delivery
  reviewId?: string
}

export type Verdict = 'confirmed' | 'needs-check' | 'dismissed'

export type VerdictEntry = { n: number; claim: string; verdict: Verdict; evidence: string; reason: string }

export type RevEntry = {
  status: 'starting' | 'running' | 'done' | 'failed'
  session: string
  target: string | null
  bundleKey: string
  fingerprint: string
  agentId?: string
  startedAt: number
  finishedAt?: number
  calls: number
  verdicts?: VerdictEntry[]
  overflow?: boolean
  partial?: boolean
  failure?: string
  denied?: { count: number; reasons: string[] }
}

export type RefEntry = { at: number; session: string | null; name?: string }

/** The fixed words a refusal is recorded with (guard.ts GuardWord). */
export const DENY_WORDS: ReadonlySet<string> = new Set(['도구', '입력 칸', '상한', '철자', '폴더 밖', '금지 이름', '링크', '너무 깊음', '패턴', '결과 많음', '검색 실패', '확인 실패'])

export const MSG = 'msg:'
export const REV = 'rev:'
export const REF = 'ref:'

/** Ids the ledger may name (agent ids, review ids). */
export const ID_SHAPE = /^[a-z0-9]{12,64}$/
/** A session id as Claude Code writes it. */
export const SESSION_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'

export function randomId(length: number): string {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  let out = ''
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length]
  return out
}

export function msgKey(session: string, at: number): string {
  return `${MSG}${session}:${Math.floor(at)}-${randomId(6)}`
}

/** The time a msg: key was written, or NaN when the key is not ours. */
export function msgKeyTime(key: string): number {
  const m = /^msg:.+:(\d{1,16})-[a-z0-9]{6}$/.exec(key)
  return m ? Number(m[1]) : NaN
}

/** The session a msg: key belongs to. */
export function msgKeySession(key: string): string | null {
  const m = /^msg:(.+):\d{1,16}-[a-z0-9]{6}$/.exec(key)
  return m?.[1] ?? null
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
/** A string field read back from the ledger, cleaned again (another process may have written it). */
const str = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.length <= max ? cleanChars(v) : undefined)
/** A path field read back: kept only when it is already clean (paths are never rewritten). */
const pathStr = (v: unknown): string | undefined => pathField(v) ?? undefined
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

export function parseMsg(key: string, v: unknown): (MsgEntry & { key: string }) | null {
  if (!isObj(v)) return null
  const kind = v.kind === 'sent' || v.kind === 'received' ? v.kind : null
  const at = num(v.at)
  const session = str(v.session, 100)
  const text = str(v.text, kind === 'sent' ? LIMITS.sent : LIMITS.received)
  if (!kind || at === undefined || !session || text === undefined) return null
  // An entry belongs to the session its key names; a value claiming another session is forged.
  if (msgKeySession(key) !== session) return null
  const cwd = v.cwd === null ? null : (pathStr(v.cwd) ?? null)
  const entry: MsgEntry & { key: string } = {
    key,
    id: str(v.id, 200) ?? key,
    at,
    kind,
    session,
    cwd,
    text,
    // "cut" is believed only for a text near its cap: it switches linking from equality to a prefix.
    // (or one that ends with the mask: masking can shrink a cut text far below its cap).
    truncated: v.truncated === true && (text.length >= (kind === 'sent' ? LIMITS.sent : LIMITS.received) - 64 || text.endsWith(MASK)),
  }
  const toName = str(v.toName, 100)
  if (toName !== undefined) entry.toName = toName
  if (isObj(v.delivery) && typeof v.delivery.isDelivered === 'boolean') {
    entry.delivery = { isDelivered: v.delivery.isDelivered }
    const reason = str(v.delivery.reason, 200)
    if (reason !== undefined) entry.delivery.reason = reason
  }
  const reviewId = str(v.reviewId, 64)
  if (reviewId !== undefined && ID_SHAPE.test(reviewId)) entry.reviewId = reviewId
  return entry
}

const STATUSES = ['starting', 'running', 'done', 'failed'] as const

export function parseRev(v: unknown): RevEntry | null {
  if (!isObj(v)) return null
  const status = STATUSES.find(s => s === v.status)
  const startedAt = num(v.startedAt)
  const bundleKey = str(v.bundleKey, 400)
  if (!status || startedAt === undefined || bundleKey === undefined) return null
  const rev: RevEntry = {
    status,
    session: str(v.session, 100) ?? '',
    target: pathStr(v.target) ?? null,
    bundleKey,
    fingerprint: str(v.fingerprint, 64) ?? '',
    startedAt,
    calls: num(v.calls) ?? 0,
  }
  const agentId = str(v.agentId, 64)
  if (agentId !== undefined && ID_SHAPE.test(agentId)) rev.agentId = agentId
  const finishedAt = num(v.finishedAt)
  if (finishedAt !== undefined) rev.finishedAt = finishedAt
  if (Array.isArray(v.verdicts)) {
    rev.verdicts = v.verdicts.slice(0, 8).flatMap(x => {
      if (!isObj(x)) return []
      const verdict = (['confirmed', 'needs-check', 'dismissed'] as const).find(s => s === x.verdict) ?? 'needs-check'
      return [
        {
          n: num(x.n) ?? 0,
          claim: str(x.claim, 120) ?? '',
          verdict,
          evidence: str(x.evidence, 160) ?? '근거 없음',
          reason: str(x.reason, 120) ?? '',
        },
      ]
    })
  }
  if (v.overflow === true) rev.overflow = true
  if (v.partial === true) rev.partial = true
  const failure = str(v.failure, 60)
  if (failure !== undefined) rev.failure = failure
  if (isObj(v.denied)) {
    rev.denied = {
      count: num(v.denied.count) ?? 0,
      reasons: Array.isArray(v.denied.reasons)
        ? v.denied.reasons.filter((r): r is string => typeof r === 'string' && DENY_WORDS.has(r)).slice(-20)
        : [],
    }
  }
  return rev
}

export function parseRef(v: unknown): RefEntry | null {
  if (!isObj(v)) return null
  const at = num(v.at)
  if (at === undefined) return null
  const session = typeof v.session === 'string' && SESSION_SHAPE.test(v.session) ? v.session : null
  const ref: RefEntry = { at, session }
  const name = str(v.name, 64)
  if (name !== undefined) ref.name = name
  return ref
}

/** Time limits after which a review that never finished counts as failed. */
export const STALE = { starting: 2 * 60_000, running: 30 * 60_000 } as const

/** A review still within its time. A start time in the future (a forged entry) is not live. */
export function isLive(rev: { status: string; startedAt: number }, now: number): boolean {
  const age = now - rev.startedAt
  if (age < 0) return false
  if (rev.status === 'starting') return age < STALE.starting
  if (rev.status === 'running') return age < STALE.running
  return false
}

export const DAY = 24 * 60 * 60_000
export const KEEP_MS = 14 * DAY
export const CAPS = { msg: 200, rev: 50, ref: 1000 } as const
