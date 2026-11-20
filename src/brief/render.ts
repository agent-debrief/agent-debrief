// The two panes (DESIGN.md §④ brief, §⑤ map). Claims are the answering side's words: quoted.
import type { EngineInterface } from 'claude-code'

import type { BriefLine, BriefView, MapView } from '../../types'
import { mem } from '../verify/state'
import { label, t, tf } from '../i18n'
import { FORMAT_ERROR } from '../verify/result'

type $ = EngineInterface

const S_BRIEF = { plugin: 'agent-debrief', key: 'brief' } as const
const S_MAP = { plugin: 'agent-debrief', key: 'map' } as const
const TREE_LIMIT = 100_000

/** Stored values that are the plugin's own (not a session's words), labelled in the shown language. */
const FOLDER_UNKNOWN = '(폴더 모름)'
const NO_EVIDENCE = '근거 없음'
const only = (s: string, code: string) => (s === code ? label(s) : s)
const claimText = (s: string) => (/^\(주장 #\d+\)$/.test(s) ? label(s) : s)

const hm = (t: number) => {
  const d = new Date(t)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

// The refuter's claim, evidence and reason are its own words: only the plugin's fixed values in them are labelled.
const line = (l: BriefLine) => `  • ${only(l.session, FOLDER_UNKNOWN)}: “${claimText(l.claim)}” — ${only(l.evidence, NO_EVIDENCE)}${l.reason ? ` · ${only(l.reason, FORMAT_ERROR)}` : ''}`

/** The text rows of the brief pane, the candidate rows first (what `run` would start, in order). */
export function briefLines(b: BriefView | null): { lines: string[]; listChars: number } {
  if (!b) return { lines: [t('noBrief')], listChars: 0 }
  const lines: string[] = []
  lines.push(tf('briefHead', b.done, b.running, b.remaining))
  if (b.runNote) lines.push(b.runNote)
  // listChars: where the last row `run` would start ends, counted from the top of the drawing.
  let listChars = 0
  if (b.candidates.length > 0) {
    lines.push('', t('candidatesHead'))
    for (const c of b.candidates) {
      const note = c.note ? ` (${label(c.note)})` : ''
      const peer = only(c.peer, FOLDER_UNKNOWN)
      const row = c.refusal ? `  ✗ ${peer}${note}: ${t('notStarted')} — ${label(c.refusal)}` : `  ${c.willRun ? '▶' : '·'} ${peer}${note}: ${c.target}`
      lines.push(row)
      if (c.willRun) listChars = lines.reduce((n, l) => n + l.length + 1, 0)
    }
  }
  if (b.rows.length > 0) {
    lines.push('', t('quoted'))
    const all = { confirmed: [] as BriefLine[], needsCheck: [] as BriefLine[], dismissed: [] as BriefLine[] }
    for (const r of b.rows) {
      all.confirmed.push(...r.confirmed)
      all.needsCheck.push(...r.needsCheck)
      all.dismissed.push(...r.dismissed)
      if (r.partial) lines.push(`  ${t('partial')} ${only(r.peer, FOLDER_UNKNOWN)}`)
      if (r.overflow) lines.push(`  ${t('overflow')} ${only(r.peer, FOLDER_UNKNOWN)}`)
      if (r.status !== '검토 끝') lines.push(`  ${only(r.peer, FOLDER_UNKNOWN)}: ${label(r.status)}`)
    }
    lines.push(t('confirmed'), ...all.confirmed.map(line))
    lines.push(t('needsCheck'), ...all.needsCheck.map(line))
    lines.push(t('dismissed'), ...all.dismissed.map(line))
    lines.push('', tf('checkYourself', all.needsCheck.length))
  }
  return { lines, listChars }
}

export function mapLines(m: MapView | null): string[] {
  if (!m) return [t('noMap')]
  const out = [tf('mapHead', m.sessions)]
  for (const e of m.edges) {
    const head = `${e.old ? t('earlier') : ''}${only(e.from, FOLDER_UNKNOWN)} ──${t('asked')} ${hm(e.sentAt)}──▶ ${only(e.to, FOLDER_UNKNOWN)}`
    const tail = e.undelivered ? t('notDelivered') : e.answeredAt ? `${t('answered')} ${hm(e.answeredAt)}${e.inferred ? t('inferred') : ''}` : t('noAnswer')
    out.push(`${head}   ${tail}`)
    if (e.review) out.push(`      ${t('review')}: ${label(e.review)}`)
  }
  if (m.unlinked !== undefined) out.push(tf('unlinked', m.unlinked))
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
