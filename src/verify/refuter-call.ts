// The refuter's tool calls at tool.call and tool.check (DESIGN.md §③ "경로 가드", "대신 허락",
// "검토자의 다른 도구", "호출 수·시간 상한").
import type { EngineInterface, ToolCallResult } from 'claude-code'

import type { Review } from '../../types'
import { type GuardWord, LIMIT_CALLS, LIMIT_MS, fieldsOk, filterNames, judgeInput, noteDenied, noteRead, realPathOf } from './guard'
import { identify } from './identity'
import { canon, isWindowsPath } from './paths'
import { type Core, permit } from './permit'
import { isFull, mem, persist } from './state'

type $ = EngineInterface
type Input = Record<string, unknown> & { tool: unknown }
type Next = (e: never) => Promise<ToolCallResult>

const ENDED = 'agent-debrief: 검토가 끝났습니다'
const UNSURE = 'agent-debrief: 하위 에이전트를 확인하지 못해 막았습니다'

function refuse($: $, rid: string, word: GuardWord, text: string): ToolCallResult {
  noteDenied($, rid, word)
  return { deny: text }
}

const asRecord = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {})

/** A refuter call at tool.call. `next` is the chain beneath. */
export async function refuterToolCall($: $, e: Input, next: Next, rid: string): Promise<ToolCallResult> {
  const r = mem.reviews[rid]
  if (!r || !isFull(r)) return { deny: ENDED }
  const review: Review = r
  const tool = String(e.tool)
  if (tool === 'SubagentHandback') {
    return fieldsOk('SubagentHandback', e) ? next(e as never) : refuse($, rid, '입력 칸', 'agent-debrief: 허용되지 않은 입력 칸이 있습니다')
  }
  if (tool !== 'Read' && tool !== 'Grep' && tool !== 'Glob') return refuse($, rid, '도구', 'agent-debrief: 검토자는 이 도구를 쓸 수 없습니다')
  const now = await $.clock.now()
  if (review.calls >= LIMIT_CALLS || now - review.startedAt > LIMIT_MS) return refuse($, rid, '상한', 'agent-debrief: 검토 상한 도달')
  review.calls += 1
  void persist($, ['reviews'])

  const stat = realPathOf($)
  const v = await judgeInput(review, e, stat, true)
  if (!v.ok) return refuse($, rid, v.word, v.text)
  const win = isWindowsPath(review.target)

  if (tool === 'Read') {
    const ran = await next(v.input as never)
    if (ran.deny !== undefined) return ran
    // The path is stat-ed again after the read and must still land on the very real path the guard checked.
    const after = await stat(String(v.input.file_path))
    if (after === null || canon(after, win) !== v.real) return refuse($, rid, '링크', 'agent-debrief: 읽는 동안 경로가 바뀌었습니다')
    noteRead($, rid, review.target, [after, String(v.input.file_path)])
    return ran
  }

  if (tool === 'Grep') {
    const sent = { ...v.input, output_mode: 'files_with_matches', head_limit: 0, offset: 0 }
    const ran = await next(sent as never)
    if (ran.deny !== undefined) return ran
    if (ran.isError) return refuse($, rid, '검색 실패', 'agent-debrief: 검색이 실패했습니다')
    const res = asRecord(ran.result)
    if (res.timedOut === true) return refuse($, rid, '검색 실패', 'agent-debrief: 검색 시간이 넘었습니다. 범위를 좁히세요')
    const names = Array.isArray(res.filenames) ? res.filenames : []
    const window = { limit: typeof e.head_limit === 'number' ? e.head_limit : undefined, offset: typeof e.offset === 'number' ? e.offset : undefined }
    const f = await filterNames(review.target, names, stat, window)
    if (!f.ok) return refuse($, rid, f.word, 'agent-debrief: 결과가 너무 많습니다. 범위를 좁히세요')
    noteRead($, rid, review.target, f.names)
    const result: Record<string, unknown> = { mode: 'files_with_matches', filenames: f.names, numFiles: f.names.length }
    if (f.cut) result.appliedLimit = 100
    return { result } as unknown as ToolCallResult
  }

  // Glob
  const ran = await next(v.input as never)
  if (ran.deny !== undefined) return ran
  if (ran.isError) return refuse($, rid, '검색 실패', 'agent-debrief: 검색이 실패했습니다')
  const res = asRecord(ran.result)
  if (res.truncated === true) return refuse($, rid, '결과 많음', 'agent-debrief: 결과가 100개를 넘습니다. 범위를 좁히세요')
  if (res.timedOut === true || res.countIsComplete === false) return refuse($, rid, '검색 실패', 'agent-debrief: 검색이 끝나지 않았습니다. 범위를 좁히세요')
  const names = Array.isArray(res.filenames) ? res.filenames : []
  const f = await filterNames(review.target, names, stat, {})
  if (!f.ok) return refuse($, rid, f.word, 'agent-debrief: 결과가 너무 많습니다. 범위를 좁히세요')
  // Glob only lists names: they are not "read" and cannot be cited as evidence.
  const result = { filenames: f.names, numFiles: f.names.length, truncated: false, durationMs: typeof res.durationMs === 'number' ? res.durationMs : 0 }
  return { result } as unknown as ToolCallResult
}

/** The words for a call refused because its loop is an ended or unplaceable refuter. */
export const refusalText = (kind: 'refuter-ended' | 'unknown') => (kind === 'refuter-ended' ? ENDED : UNSURE)

type CheckInput = { tool: string; input: unknown; agentId?: string; ceiling?: unknown; approver?: unknown; isReadOnly?: true }
type CheckResult = Core

/** tool.check: the guard again on the final input, then the one allowed rewrite of core's ask. */
export async function refuterToolCheck($: $, e: CheckInput, next: (e: CheckInput) => Promise<CheckResult>): Promise<CheckResult> {
  if (e.agentId === undefined) return next(e)
  const who = await identify($, e.agentId)
  if (who.kind === 'other') return next(e)
  if (who.kind !== 'refuter') return { decision: 'deny', reason: refusalText(who.kind === 'main' ? 'unknown' : who.kind) }
  const r = mem.reviews[who.reviewId]
  if (!r || !isFull(r)) return { decision: 'deny', reason: ENDED }
  const tool = String(e.tool)
  if (tool === 'SubagentHandback') return next(e)
  const input: Input = { ...asRecord(e.input), tool }
  const v = await judgeInput(r, input as Input, realPathOf($), false)
  if (!v.ok) return { decision: 'deny', reason: v.text }
  const core = await next(e)
  const path = tool === 'Read' ? input.file_path : input.path
  const out = permit(
    {
      isRefuter: true,
      guardPassed: true,
      tool,
      isReadOnly: e.isReadOnly === true,
      ceiling: e.ceiling,
      approver: e.approver,
      path: typeof path === 'string' ? path : undefined,
    },
    core,
  )
  return out === 'allow' ? { ...core, decision: 'allow' } : core
}
