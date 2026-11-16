// "결과 검사" (DESIGN.md §③): the refuter's JSON is checked claim by claim before it is stored.
import type { VerdictEntry } from '../ledger/entries'
import { LIMITS, normalize, shortField } from '../ledger/text'
import { canon, isWindowsPath, relSegments, within } from './paths'

const VERDICTS = new Set(['confirmed', 'needs-check', 'dismissed'])
const MAX_CLAIMS = 8
const NO_EVIDENCE = '근거 없음'
export const FORMAT_ERROR = '검토 결과 형식 오류'

/** Escapes JSON does not have (`\X`, X not one of "\/bfnrtu) become `X`: the engine inserts `\` before tag-like text. */
export function unescapeForeign(s: string): string {
  return s.replace(/\\(.)/gs, (m, c: string) => ('"\\/bfnrtu'.includes(c) ? m : c))
}

/** The last `{"claims":` block in the text, parsed; null when there is none or it does not parse. */
export function lastClaimsBlock(text: string): unknown[] | null {
  const src = unescapeForeign(text)
  let at = src.lastIndexOf('{"claims"')
  // At most 20 candidate blocks, last first: a long answer cannot make this quadratic.
  for (let tries = 0; at >= 0 && tries < 20; tries++) {
    const parsed = parseObjectAt(src, at)
    if (parsed && Array.isArray((parsed as { claims?: unknown }).claims)) return (parsed as { claims: unknown[] }).claims
    at = at === 0 ? -1 : src.lastIndexOf('{"claims"', at - 1)
  }
  return null
}

/** Parses the balanced JSON object that starts at `at`. */
function parseObjectAt(s: string, at: number): unknown {
  let depth = 0
  let inStr = false
  for (let i = at; i < s.length; i++) {
    const ch = s[i]
    if (inStr) {
      if (ch === '\\') i++
      else if (ch === '"') inStr = false
      continue
    }
    if (ch === '"') inStr = true
    else if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth === 0) {
        try {
          return JSON.parse(s.slice(at, i + 1))
        } catch {
          return null
        }
      }
    }
  }
  return null
}

/**
 * `<path>:<line>` or `<path>:<line>-<line>`, where the path is one the refuter really read this run
 * (relative to the target in `readPaths`). Stored relative, 160 characters at most; else "근거 없음".
 */
export function checkEvidence(raw: unknown, target: string, readPaths: readonly string[]): string {
  if (typeof raw !== 'string') return NO_EVIDENCE
  const m = /^(.+?):(\d{1,7})(?:-(\d{1,7}))?$/.exec(raw.trim())
  if (!m) return NO_EVIDENCE
  const [, pathPart, a, b] = m
  if (!pathPart) return NO_EVIDENCE
  const win = isWindowsPath(target)
  const root = canon(target, win)
  if (root === null) return NO_EVIDENCE
  let rel: string
  const asAbs = canon(pathPart, win)
  if (asAbs !== null && (win ? /^[A-Z]:\//.test(asAbs) : asAbs.startsWith('/'))) {
    if (!within(asAbs, root, false)) return NO_EVIDENCE
    rel = relSegments(asAbs, root).join('/')
  } else {
    rel = (win ? pathPart.replace(/\\/g, '/') : pathPart).replace(/^\.\//, '')
  }
  if (!readPaths.includes(rel)) return NO_EVIDENCE
  const out = `${rel}:${a}${b ? `-${b}` : ''}`
  if (out.length > LIMITS.evidence) return NO_EVIDENCE
  // A path that looks like a secret assignment is not stored either.
  if (normalize(out, LIMITS.evidence).text !== out) return NO_EVIDENCE
  return out
}

export type Checked = { verdicts: VerdictEntry[]; overflow: boolean; formatError: boolean }

/** Checks every claim. `answerTexts` are the normalized answer texts the refuter was given. */
export function checkClaims(claims: unknown[] | null, answerTexts: readonly string[], target: string, readPaths: readonly string[]): Checked {
  if (claims === null) {
    return { verdicts: [{ n: 0, claim: '(주장 #0)', verdict: 'needs-check', evidence: NO_EVIDENCE, reason: FORMAT_ERROR }], overflow: false, formatError: true }
  }
  const verdicts: VerdictEntry[] = []
  for (const [i, c] of claims.slice(0, MAX_CLAIMS).entries()) {
    const o = typeof c === 'object' && c !== null ? (c as Record<string, unknown>) : {}
    const n = typeof o.n === 'number' && Number.isInteger(o.n) && o.n > 0 && o.n < 1000 ? o.n : i + 1
    const verdict = typeof o.verdict === 'string' && VERDICTS.has(o.verdict) ? (o.verdict as VerdictEntry['verdict']) : 'needs-check'
    const claimNorm = typeof o.claim === 'string' ? normalize(o.claim, 100000).text : ''
    const inAnswer = claimNorm.length > 0 && answerTexts.some(t => t.includes(claimNorm))
    verdicts.push({
      n,
      claim: inAnswer ? shortField(claimNorm, LIMITS.claim) : `(주장 #${n})`,
      verdict,
      evidence: checkEvidence(o.evidence, target, readPaths),
      reason: shortField(o.reason, LIMITS.reason),
    })
  }
  return { verdicts, overflow: claims.length > MAX_CLAIMS, formatError: false }
}
