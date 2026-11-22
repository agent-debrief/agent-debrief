// The refuter's path guard (DESIGN.md §③ "경로 가드"), at tool.call; and the same check at tool.check.
import type { EngineInterface } from 'claude-code'

import type { Review } from '../../types'
import { canon, isForbidden, isWindowsPath, patternProblem, relSegments, spellingProblem, within } from './paths'
import { isFull, mem, persist } from './state'
import { label, t, tf } from '../i18n'

type $ = EngineInterface
type Input = Record<string, unknown> & { tool: unknown }

export const LIMIT_CALLS = 80
export const LIMIT_MS = 10 * 60_000
const MAX_READ_PATHS = 1000
const MAX_NAMES = 1000
/** Parts (folders and the file name) a path may have below the target (each one is stat-ed by the link walk). */
const MAX_DEPTH = 64
const KEEP_NAMES = 100

const COMMON = new Set(['tool', 'tool_use_id', 'agentId', 'requestMeta'])
const FIELDS: Record<string, ReadonlySet<string>> = {
  Read: new Set(['file_path', 'offset', 'limit', 'pages', 'allow_large']),
  Grep: new Set(['pattern', 'path', 'glob', 'output_mode', '-A', '-B', '-C', 'context', '-n', '-i', '-o', 'type', 'head_limit', 'offset', 'multiline']),
  Glob: new Set(['pattern', 'path']),
  SubagentHandback: new Set(['message']),
}

export type GuardWord = '도구' | '입력 칸' | '상한' | '철자' | '폴더 밖' | '금지 이름' | '링크' | '너무 깊음' | '패턴' | '결과 많음' | '검색 실패' | '확인 실패'

/** `real` is the canon real path the guard checked (Read: the file; Grep/Glob: the folder). */
export type Verdict = { ok: true; input: Input; real: string } | { ok: false; word: GuardWord; text: string }

const deny = (word: GuardWord, text: string): Verdict => ({ ok: false, word, text })

/** Records a refusal in the review: the count and the last 20 fixed words. */
export function noteDenied($: $, reviewId: string, word: GuardWord): void {
  const r = mem.reviews[reviewId]
  if (!r || !isFull(r)) return
  r.denied.count += 1
  r.denied.reasons = [...r.denied.reasons, word].slice(-20)
  void persist($, ['reviews'])
}

/** Field allow-list (§③ "입력 칸 허용 목록"). `consent` is never allowed. */
export function fieldsOk(tool: string, e: Input): boolean {
  const allowed = FIELDS[tool]
  if (!allowed) return false
  for (const k of Object.keys(e)) {
    if (k === 'consent') return false
    if (COMMON.has(k)) {
      if (k === 'requestMeta') {
        if (typeof e[k] !== 'object' || e[k] === null) return false
      } else if (typeof e[k] !== 'string') return false
      continue
    }
    if (!allowed.has(k)) return false
  }
  if (tool === 'SubagentHandback' && typeof e.message !== 'string') return false
  return true
}

/**
 * The two file-system facts the guard reads. `real`: the realPath, or null when stat fails or gives none. `isLink`:
 * whether the path itself is a link, without resolving it, or null when stat fails or does not say. The guard denies on
 * null.
 */
export type Stat = {
  real: (p: string) => Promise<string | null>
  isLink: (p: string) => Promise<boolean | null>
}

export function statOf($: $): Stat {
  return {
    real: async p => {
      try {
        const s = await $.fs.stat(p, { resolve: true })
        return typeof s.realPath === 'string' && s.realPath.length > 0 ? s.realPath : null
      } catch {
        return null
      }
    },
    isLink: async p => {
      try {
        const s = await $.fs.stat(p)
        return s.isLink === true ? true : s.isLink === false ? false : null
      } catch {
        return null
      }
    },
  }
}

/** The same facts, each path asked once for the life of this object (one tool call's names). */
function remembered(stat: Stat): Stat {
  const links = new Map<string, Promise<boolean | null>>()
  return {
    real: stat.real,
    isLink: p => {
      let v = links.get(p)
      if (v === undefined) {
        v = stat.isLink(p)
        links.set(p, v)
      }
      return v
    },
  }
}

/**
 * One path the refuter names: spelling → spelling inside target → stat → realPath inside → forbidden names → no link
 * on the way. `allowEqual` is true for Grep/Glob folders (the target itself).
 */
export async function checkPath(target: string, p: unknown, allowEqual: boolean, stat: Stat): Promise<{ ok: true; real: string } | { ok: false; word: GuardWord }> {
  const win = isWindowsPath(target)
  const root = canon(target, win)
  if (root === null) return { ok: false, word: '확인 실패' }
  const sp = spellingProblem(p, win)
  if (sp !== null) return { ok: false, word: sp === '네트워크' || sp === '상대 경로' ? '폴더 밖' : '철자' }
  const spelled = canon(p as string, win)
  if (spelled === null || !within(spelled, root, allowEqual)) return { ok: false, word: '폴더 밖' }
  if (isForbidden(relSegments(spelled, root))) return { ok: false, word: '금지 이름' }
  if (relSegments(spelled, root).length > MAX_DEPTH) return { ok: false, word: '너무 깊음' }
  const real = await stat.real(p as string)
  if (real === null) return { ok: false, word: '링크' }
  const realC = canon(real, win)
  if (realC === null || !within(realC, root, allowEqual)) return { ok: false, word: '링크' }
  if (isForbidden(relSegments(realC, root))) return { ok: false, word: '금지 이름' }
  // A second defence that does not rest on realPath resolving Windows junctions (gate G8 measured that on 2.1.318 and
  // 2.1.325 only; a later Claude Code may run): the target, each folder under it on the way, and the path itself,
  // asked without resolving, must say it is not a link (DESIGN.md §③ "접합점"). The folders above the target were
  // asked when the review started (run.ts resolveTarget).
  if ((await stat.isLink(root)) !== false) return { ok: false, word: '링크' }
  let at = root
  for (const seg of relSegments(spelled, root)) {
    at = `${at}/${seg}`
    if ((await stat.isLink(at)) !== false) return { ok: false, word: '링크' }
  }
  return { ok: true, real: realC }
}

/** The input checks shared by tool.call and tool.check. `fill` adds `path: target` (tool.call only). */
export async function judgeInput(review: Review, e: Input, stat: Stat, fill: boolean): Promise<Verdict> {
  const tool = String(e.tool)
  if (tool !== 'Read' && tool !== 'Grep' && tool !== 'Glob') return deny('도구', t('badTool'))
  if (!fieldsOk(tool, e)) return deny('입력 칸', t('badField'))
  if (tool === 'Read') {
    const c = await checkPath(review.target, e.file_path, false, stat)
    if (!c.ok) return deny(c.word, tf('outsideRead', label(c.word)))
    return { ok: true, input: e, real: c.real }
  }
  for (const k of ['pattern', 'glob', 'type'] as const) {
    const v = e[k]
    if (typeof v === 'string' && v.startsWith('-')) return deny('패턴', t('dashPattern'))
  }
  if (tool === 'Glob' ? patternProblem(e.pattern) : patternProblem(e.glob)) return deny('패턴', t('pathInPattern'))
  if (tool === 'Grep' && typeof e.pattern !== 'string') return deny('패턴', t('noPattern'))
  let input = e
  if (e.path === undefined) {
    if (!fill) return deny('폴더 밖', t('noPath'))
    input = { ...e, path: review.target }
  }
  const c = await checkPath(review.target, input.path, true, stat)
  if (!c.ok) return deny(c.word, tf('outsideFind', label(c.word)))
  return { ok: true, input, real: c.real }
}

export type Limits = { limit?: number; offset?: number }

/** Grep/Glob result names: spelling and names first (no stat), then stat until 100 pass, then the refuter's window. */
export async function filterNames(
  target: string,
  names: readonly unknown[],
  stat: Stat,
  window: Limits,
): Promise<{ ok: true; names: string[]; cut: boolean } | { ok: false; word: GuardWord }> {
  const win = isWindowsPath(target)
  const root = canon(target, win)
  if (root === null) return { ok: false, word: '확인 실패' }
  const first: string[] = []
  for (const n of names) {
    if (typeof n !== 'string' || spellingProblem(n, win) !== null) continue
    const c = canon(n, win)
    if (c === null || !within(c, root, false) || isForbidden(relSegments(c, root))) continue
    first.push(n)
  }
  if (first.length > MAX_NAMES) return { ok: false, word: '결과 많음' }
  const kept: string[] = []
  let cut = false
  const once = remembered(stat)
  for (const n of first) {
    if (kept.length >= KEEP_NAMES) {
      cut = true
      break
    }
    const r = await checkPath(target, n, false, once)
    if (r.ok) kept.push(n)
  }
  const offset = typeof window.offset === 'number' && window.offset > 0 ? Math.floor(window.offset) : 0
  const limit = typeof window.limit === 'number' && window.limit > 0 ? Math.floor(window.limit) : Infinity
  return { ok: true, names: kept.slice(offset, offset + limit), cut }
}

/** Adds read paths (relative to the target) for evidence checks; at most 1000. */
export function noteRead($: $, reviewId: string, target: string, reals: readonly string[]): void {
  const r = mem.reviews[reviewId]
  if (!r || !isFull(r)) return
  const win = isWindowsPath(target)
  const root = canon(target, win)
  if (root === null) return
  let changed = false
  for (const real of reals) {
    const c = canon(real, win)
    if (c === null || !within(c, root, false)) continue
    const rel = relSegments(c, root).join('/')
    if (!r.readPaths.includes(rel) && r.readPaths.length < MAX_READ_PATHS) {
      r.readPaths.push(rel)
      changed = true
    }
  }
  if (changed) void persist($, ['reviews'])
}
