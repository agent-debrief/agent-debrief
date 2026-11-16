// Text the ledger stores: character cleanup, whitespace, redaction, length caps.
// DESIGN.md §② "정규화", "글자 정리", "가림 처리".

/** Characters removed outright: bidi controls, zero-width marks, C1 controls. */
const REMOVED = /[\u202A-\u202E\u2066-\u2069\u200B-\u200F\uFEFF\u00AD\u034F\u180E\u206A-\u206F\u0080-\u009F\u061C]/g
/** C0 controls and DEL become a space. */
const CONTROL = /[\u0000-\u001F\u007F]/g
/** A surrogate half that is not part of a pair. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g

export const MASK = '[REDACTED]'

/** Whole-match patterns: the match is replaced by MASK. */
const WHOLE: readonly RegExp[] = [
  /\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}/g,
  /\bgh[po]_[A-Za-z0-9]{36,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{22,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bxox[abpr]-[A-Za-z0-9-]{10,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\bBearer\s+[A-Za-z0-9._~+/-]{20,}=*/g,
  /\bgh[sur]_[A-Za-z0-9]{36,}/g,
  /\bglpat-[A-Za-z0-9_-]{20,}/g,
  /\b[sr]k_(?:live|test)_[A-Za-z0-9]{20,}/g,
  /\bAIza[0-9A-Za-z_-]{35}\b/g,
  /\bhf_[A-Za-z0-9]{30,}/g,
  /\bnpm_[A-Za-z0-9]{36}\b/g,
  /\bxapp-[A-Za-z0-9-]{20,}/g,
  /\bASIA[0-9A-Z]{16}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,4096}\.eyJ[A-Za-z0-9_-]{10,4096}\.[A-Za-z0-9_-]{10,}/g,
]

/** The password of a connection string: only that part is masked. */
const CONNECTION = /(\b\w+:\/\/[^\s:/@]{1,256}:)[^\s@]{3,256}(@)/g
/** `name = value` where the name says secret: only the value is masked. */
const NAMED = /(\b\w{0,64}?(?:secret|token|password|passwd|api_?key)\w{0,64}['"]?\s*[:=]\s*['"]?)[^\s'"]{8,}/gi

const ALL: readonly RegExp[] = [...WHOLE, CONNECTION, NAMED]

/** Removes or replaces characters a stored field must not hold. */
export function cleanChars(s: string): string {
  return s.replace(REMOVED, '').replace(CONTROL, ' ').replace(LONE_SURROGATE, '\uFFFD')
}

export function redact(s: string): string {
  let out = s
  for (const re of WHOLE) out = out.replace(re, MASK)
  out = out.replace(CONNECTION, `$1${MASK}$2`)
  out = out.replace(NAMED, `$1${MASK}`)
  return out
}

/** True when any redaction pattern matches. */
export function hasSecretShape(s: string): boolean {
  return ALL.some(re => {
    re.lastIndex = 0
    const hit = re.test(s)
    re.lastIndex = 0
    return hit
  })
}

/** Cuts to `limit` UTF-16 units without leaving half a surrogate pair. */
export function cutUnits(s: string, limit: number): string {
  if (s.length <= limit) return s
  let end = limit
  const last = s.charCodeAt(end - 1)
  if (last >= 0xd800 && last <= 0xdbff) end -= 1
  return s.slice(0, end)
}

export type Normalized = { text: string; truncated: boolean }

/**
 * The one normalization for sent, received and prompt.submit text:
 * cleanup → collapse whitespace → trim → pre-cut (limit + 8192) → redact → cut.
 */
export function normalize(raw: string, limit: number): Normalized {
  const collapsed = cleanChars(String(raw)).replace(/\s+/g, ' ').trim()
  let preCut = cutUnits(collapsed, limit + 8192)
  const wasPreCut = preCut.length < collapsed.length
  // A key the pre-cut sliced through is a run of non-space characters at the end: drop that run
  // whole, so masking an earlier match cannot pull a fragment of it into the kept part.
  if (wasPreCut) preCut = preCut.slice(0, Math.max(0, preCut.lastIndexOf(' '))).trimEnd()
  const masked = redact(preCut)
  const text = cutUnits(masked, limit)
  return { text, truncated: wasPreCut || text.length < masked.length }
}

/** A short field (names, reasons): cleanup, collapse, redact, cut. */
export function shortField(raw: unknown, limit: number): string {
  return normalize(typeof raw === 'string' ? raw : String(raw ?? ''), limit).text
}

const PATH_BAD = /[\u0000-\u001F\u007F]/

/** A path field (cwd, target): stored as is, or null when it cannot be trusted. */
export function pathField(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 500) return null
  if (PATH_BAD.test(raw)) return null
  LONE_SURROGATE.lastIndex = 0
  if (LONE_SURROGATE.test(raw)) {
    LONE_SURROGATE.lastIndex = 0
    return null
  }
  LONE_SURROGATE.lastIndex = 0
  if (hasSecretShape(raw)) return null
  return raw
}

export const LIMITS = {
  sent: 1200,
  received: 2000,
  inbound: 4000,
  session: 100,
  toName: 100,
  deliveryReason: 200,
  name: 64,
  claim: 120,
  evidence: 160,
  reason: 120,
} as const
