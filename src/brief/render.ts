// The two panes (DESIGN.md §④ brief, §⑤ map). Claims are the answering side's words: quoted.
import type { EngineInterface } from 'claude-code'

import type { BriefLine, BriefView, MapView } from '../../types'
import { mem } from '../verify/state'

type $ = EngineInterface

const S_BRIEF = { plugin: 'agent-debrief', key: 'brief' } as const
const S_MAP = { plugin: 'agent-debrief', key: 'map' } as const
const TREE_LIMIT = 100_000

const hm = (t: number) => {
  const d = new Date(t)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

const line = (l: BriefLine) => `  • ${l.session}: “${l.claim}” — ${l.evidence}${l.reason ? ` · ${l.reason}` : ''}`

/** The text rows of the brief pane, the candidate rows first (what `run` would start, in order). */
export function briefLines(b: BriefView | null): { lines: string[]; listChars: number } {
  if (!b) return { lines: ['아직 브리핑이 없습니다. /debrief 를 치세요.'], listChars: 0 }
  const lines: string[] = []
  lines.push(`agent-debrief · 검토 끝 ${b.done}묶음 · 검토 중 ${b.running} · 남은 것 ${b.remaining}`)
  if (b.runNote) lines.push(b.runNote)
  // listChars: where the last row `run` would start ends, counted from the top of the drawing.
  let listChars = 0
  if (b.candidates.length > 0) {
    lines.push('', '검토할 수 있는 묶음 (읽게 될 폴더):')
    for (const c of b.candidates) {
      const note = c.note ? ` (${c.note})` : ''
      const row = c.refusal ? `  ✗ ${c.peer}${note}: 시작 안 함 — ${c.refusal}` : `  ${c.willRun ? '▶' : '·'} ${c.peer}${note}: ${c.target}`
      lines.push(row)
      if (c.willRun) listChars = lines.reduce((n, l) => n + l.length + 1, 0)
    }
  }
  if (b.rows.length > 0) {
    lines.push('', '따옴표 안은 답한 세션의 말입니다.')
    const all = { confirmed: [] as BriefLine[], needsCheck: [] as BriefLine[], dismissed: [] as BriefLine[] }
    for (const r of b.rows) {
      all.confirmed.push(...r.confirmed)
      all.needsCheck.push(...r.needsCheck)
      all.dismissed.push(...r.dismissed)
      if (r.partial) lines.push(`  (부분 검토) ${r.peer}`)
      if (r.overflow) lines.push(`  (주장 8개 넘음) ${r.peer}`)
      if (r.status !== '검토 끝') lines.push(`  ${r.peer}: ${r.status}`)
    }
    lines.push('✅ 확인됨', ...all.confirmed.map(line))
    lines.push('❓ 추가 확인 필요', ...all.needsCheck.map(line))
    lines.push('❌ 기각', ...all.dismissed.map(line))
    lines.push('', all.needsCheck.length > 0 ? `👉 추가 확인 필요 ${all.needsCheck.length}건: 직접 확인할 항목입니다.` : '👉 추가 확인 필요 0건.')
  }
  return { lines, listChars }
}

export function mapLines(m: MapView | null): string[] {
  if (!m) return ['아직 지도가 없습니다. /debrief map 을 치세요.']
  const out = [`agent-debrief · 협업 지도 · 세션 ${m.sessions}개`]
  for (const e of m.edges) {
    const head = `${e.old ? '(이전) ' : ''}${e.from} ──부탁 ${hm(e.sentAt)}──▶ ${e.to}`
    const tail = e.undelivered ? '⏸ 전달 안 됨' : e.answeredAt ? `답 ${hm(e.answeredAt)}${e.inferred ? ' (추정)' : ''}` : '답 없음'
    out.push(`${head}   ${tail}`)
    if (e.review) out.push(`      검토: ${e.review}`)
  }
  if (m.unlinked !== undefined) out.push(`연결 안 된 기록 ${m.unlinked}개`)
  return out
}

export async function readBrief($: $): Promise<BriefView | null> {
  return ((await $.state.get(S_BRIEF)).value ?? null) as BriefView | null
}

export async function readMap($: $): Promise<MapView | null> {
  return ((await $.state.get(S_MAP)).value ?? null) as MapView | null
}

/** The brief rows, and the list id to mark as drawn when the run list fits in the drawn part of the tree. */
export function briefTree(b: BriefView | null): { lines: string[]; drawnListId: string | null } {
  const { lines, listChars } = briefLines(b)
  return { lines, drawnListId: b?.listId && listChars <= TREE_LIMIT ? b.listId : null }
}

export function markDrawn(listId: string, surface: string): void {
  mem.drawnListId = listId
  mem.drawnSurface = surface
}
