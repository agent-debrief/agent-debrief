// The refuter's path guard (DESIGN.md §③ "경로 가드"), at tool.call; and the same check at tool.check.
import type { EngineInterface } from 'claude-code'

import type { Review } from '../../types'
import { canon, isForbidden, isWindowsPath, patternProblem, relSegments, spellingProblem, within } from './paths'
import { isFull, mem, persist } from './state'

type $ = EngineInterface
type Input = Record<string, unknown> & { tool: unknown }

export const LIMIT_CALLS = 80
export const LIMIT_MS = 10 * 60_000
const MAX_READ_PATHS = 1000
const MAX_NAMES = 1000
const KEEP_NAMES = 100

const COMMON = new Set(['tool', 'tool_use_id', 'agentId', 'requestMeta'])
const FIELDS: Record<string, ReadonlySet<string>> = {
  Read: new Set(['file_path', 'offset', 'limit', 'pages', 'allow_large']),
  Grep: new Set(['pattern', 'path', 'glob', 'output_mode', '-A', '-B', '-C', 'context', '-n', '-i', '-o', 'type', 'head_limit', 'offset', 'multiline']),
  Glob: new Set(['pattern', 'path']),
  SubagentHandback: new Set(['message']),
}

export type GuardWord = '도구' | '입력 칸' | '상한' | '철자' | '폴더 밖' | '금지 이름' | '링크' | '패턴' | '결과 많음' | '검색 실패' | '확인 실패'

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

type Stat = (p: string) => Promise<string | null>

/** realPath of a path, or null when stat fails or gives none (a guard denies without it). */
export function realPathOf($: $): Stat {
  return async p => {
    try {
      const s = await $.fs.stat(p, { resolve: true })
      return typeof s.realPath === 'string' && s.realPath.length > 0 ? s.realPath : null
    } catch {
      return null
    }
  }
}

/**
 * One path the refuter names: spelling → spelling inside target → stat → realPath inside → forbidden names.
 * `allowEqual` is true for Grep/Glob folders (the target itself).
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
  const real = await stat(p as string)
  if (real === null) return { ok: false, word: '링크' }
  const realC = canon(real, win)
  if (realC === null || !within(realC, root, allowEqual)) return { ok: false, word: '링크' }
  if (isForbidden(relSegments(realC, root))) return { ok: false, word: '금지 이름' }
  return { ok: true, real: realC }
}

/** The input checks shared by tool.call and tool.check. `fill` adds `path: target` (tool.call only). */
export async function judgeInput(review: Review, e: Input, stat: Stat, fill: boolean): Promise<Verdict> {
  const tool = String(e.tool)
  if (tool !== 'Read' && tool !== 'Grep' && tool !== 'Glob') return deny('도구', 'agent-debrief: 검토자는 이 도구를 쓸 수 없습니다')
  if (!fieldsOk(tool, e)) return deny('입력 칸', 'agent-debrief: 허용되지 않은 입력 칸이 있습니다')
  if (tool === 'Read') {
    const c = await checkPath(review.target, e.file_path, false, stat)
    if (!c.ok) return deny(c.word, `agent-debrief: 대상 폴더 밖이거나 읽을 수 없는 경로입니다 (${c.word})`)
    return { ok: true, input: e, real: c.real }
  }
  for (const k of ['pattern', 'glob', 'type'] as const) {
    const v = e[k]
    if (typeof v === 'string' && v.startsWith('-')) return deny('패턴', 'agent-debrief: - 로 시작하는 패턴은 쓸 수 없습니다')
  }
  if (tool === 'Glob' ? patternProblem(e.pattern) : patternProblem(e.glob)) return deny('패턴', 'agent-debrief: 패턴에 경로를 담을 수 없습니다')
  if (tool === 'Grep' && typeof e.pattern !== 'string') return deny('패턴', 'agent-debrief: 패턴이 없습니다')
  let input = e
  if (e.path === undefined) {
    if (!fill) return deny('폴더 밖', 'agent-debrief: path 가 없습니다')
    input = { ...e, path: review.target }
  }
  const c = await checkPath(review.target, input.path, true, stat)
  if (!c.ok) return deny(c.word, `agent-debrief: 대상 폴더 밖이거나 찾을 수 없는 경로입니다 (${c.word})`)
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
  for (const n of first) {
    if (kept.length >= KEEP_NAMES) {
      cut = true
      break
    }
    const r = await checkPath(target, n, false, stat)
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
