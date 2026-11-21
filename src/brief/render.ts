// The two panes (DESIGN.md §④ brief, §⑤ map). Claims are the answering side's words: quoted.
// Each pane is a list of blocks of lines; a line carries a tone that hooks/register.tsx turns into the
// surface's theme colours. The plain text of the lines is what tests read and what the drawn-list rule counts.
import type { EngineInterface } from 'claude-code'

import type { BriefLine, BriefRow, BriefView, CandidateRow, MapEdge, MapView } from '../../types'
import { label, t, tf } from '../i18n'
import { isRunningRow } from './views'
import { FORMAT_ERROR } from '../verify/result'
import { mem } from '../verify/state'

type $ = EngineInterface

const S_BRIEF = { plugin: 'agent-debrief', key: 'brief' } as const
const S_MAP = { plugin: 'agent-debrief', key: 'map' } as const
const TREE_LIMIT = 100_000

/** How a line is drawn (register.tsx): a title, a section head, body text, a quiet detail, a row `run` starts, a verdict. */
export type Tone = 'title' | 'head' | 'text' | 'dim' | 'run' | 'ok' | 'warn' | 'bad'
export type Line = { text: string; tone: Tone }
/** A run of lines; a card is drawn inside a rounded border (one exchange's result). */
export type Block = { lines: Line[]; card?: boolean }

/** Stored values that are the plugin's own (not a session's words), labelled in the shown language. */
const FOLDER_UNKNOWN = '(폴더 모름)'
const NO_EVIDENCE = '근거 없음'
const only = (s: string, code: string) => (s === code ? label(s) : s)
const claimText = (s: string) => (/^\(주장 #\d+\)$/.test(s) ? label(s) : s)

const pad = (n: number) => String(n).padStart(2, '0')
/** `hh:mm` on the day of `ref`, `MM/DD hh:mm` on another day (local time of the machine). */
export function when(at: number, ref: number): string {
  const d = new Date(at)
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  return d.toDateString() === new Date(ref).toDateString() ? hm : `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${hm}`
}

const L = (text: string, tone: Tone = 'text'): Line => ({ text, tone })
/**
 * A fixed text as lines: the tables cut a text longer than 45 cells with `\n` (src/i18n.ts), so a pane about
 * 45 columns wide breaks it where it was written, not inside a phrase.
 */
const Ls = (text: string, tone: Tone = 'text'): Line[] => text.split('\n').map(s => L(s, tone))
/** Detail lines under a row start here. A value (folder path, session name) begins a line, never after a label. */
const IN = '     '
const tag = (s?: string) => (s ? ` #${s}` : '')
/** A time the panes can draw: after 1970 and before the last day `Date` can hold. */
const valid = (n?: number): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0 && n < 8.64e15

/** "asked 14:05", "answered 14:21 (16 min later)": the times a row or card carries, one per line, the ones it has. */
function timeLines(x: { askedAt?: number; answeredAt?: number }, ref: number): string[] {
  const out: string[] = []
  if (valid(x.askedAt)) out.push(tf('askedAt', when(x.askedAt, ref)))
  if (valid(x.answeredAt)) out.push(tf('answeredAt', when(x.answeredAt, ref), valid(x.askedAt) ? x.answeredAt - x.askedAt : null))
  return out
}

/**
 * The lines under a row's head: its note (not on a running row: its group says it), its times, how its answer was
 * matched. The note and the matched mark keep the head's tone (they were on the head line before round 34).
 */
function rowDetails(c: CandidateRow, ref: number, head: Tone, extra: string[] = []): Line[] {
  const out: Line[] = []
  if (c.note && !isRunningRow(c)) out.push(L(`${IN}(${label(c.note)})`, head))
  for (const s of timeLines(c, ref)) out.push(L(`${IN}${s}`))
  if (c.inferred) out.push(L(`${IN}${t('inferred')}`, head))
  for (const s of extra) out.push(L(`${IN}${s}`))
  return out
}

function guide(): Line[] {
  return [...Ls(t('emptyWhat')), ...Ls(t('emptyStep1')), ...Ls(t('emptyStep2')), ...Ls(t('emptyStep3'))]
}

// The refuter's claim, evidence and reason are its own words: only the plugin's fixed values in them are labelled.
/** The verdict result.ts writes when the refuter's result is broken: claim #0 (a refuter's claims are numbered from 1). */
const isFormatError = (l: BriefLine) => l.claim === '(주장 #0)' && l.reason === FORMAT_ERROR
// One verdict: the claim, then its evidence, then its reason, each on a line of its own. The claim may be the plugin's
// `(주장 #n)` and the evidence its `근거 없음`, so the refuter's words never start after them on the same line.
const verdictLines = (l: BriefLine): Line[] => {
  const out = [L(`    • “${claimText(l.claim)}”`), L(`      ${only(l.evidence, NO_EVIDENCE)}`)]
  // A refuter's reason that spells the code stays as written: only the format-error verdict is labelled.
  if (l.reason) out.push(L(`      ${isFormatError(l) ? label(FORMAT_ERROR) : l.reason}`))
  return out
}

const isRunning = isRunningRow

/**
 * One finished review: the session it checked on a line of its own, its counts, its times, then each verdict group
 * that has lines. The card's border and padding take 4 of the pane's columns.
 */
function resultCard(r: BriefRow, ref: number): Block {
  const counts = `✅${r.confirmed.length} ❓${r.needsCheck.length} ❌${r.dismissed.length}`
  const lines: Line[] = [L(`${only(r.peer, FOLDER_UNKNOWN)}${tag(r.sessionTag)}`, 'head'), L(`${counts}${r.inferred ? ` · ${t('inferred')}` : ''}`, 'head')]
  for (const s of timeLines(r, ref)) lines.push(L(s))
  if (valid(r.reviewedAt)) lines.push(L(tf('reviewedAt', when(r.reviewedAt, ref))))
  if (r.status !== '검토 끝') lines.push(L(label(r.status), 'warn'))
  if (r.partial) lines.push(L(t('partial'), 'warn'))
  if (r.overflow) lines.push(L(t('overflow'), 'warn'))
  const groups: [BriefLine[], string, Tone][] = [
    [r.confirmed, t('confirmed'), 'ok'],
    [r.needsCheck, t('needsCheck'), 'warn'],
    [r.dismissed, t('dismissed'), 'bad'],
  ]
  for (const [items, head, tone] of groups) {
    if (items.length === 0) continue
    lines.push(L(`  ${head} (${items.length})`, tone))
    for (const l of items) lines.push(...verdictLines(l))
  }
  return { lines, card: true }
}

/** The brief pane: counts, the rows `run` would start (▶ first), the ones it won't, running reviews, then one card per result. */
export function briefBlocks(b: BriefView | null): { blocks: Block[]; listChars: number } {
  if (!b) return { blocks: [{ lines: [L(t('noBrief'), 'head'), L(''), ...guide()] }], listChars: 0 }
  const blocks: Block[] = []
  const top: Line[] = [L(tf('paneHead', when(b.at, b.at)), 'title'), ...Ls(tf('briefHead', b.done, b.running, b.remaining, b.refused ?? 0))]
  if (b.runNote) top.push(...Ls(b.runNote, 'warn'))
  blocks.push({ lines: top })
  // listChars: where the last row `run` would start ends (its folder line included), counted from the top of the drawing.
  let chars = top.reduce((n, l) => n + l.text.length + 1, 0)
  let listChars = 0
  const startable = b.candidates.filter(c => !c.refusal && !isRunning(c))
  const refused = b.candidates.filter(c => c.refusal && !isRunning(c))
  const running = b.candidates.filter(isRunning)
  if (startable.length > 0) {
    const lines: Line[] = [L(''), L(`${t('toReviewHead')} (${startable.length})`, 'head'), ...Ls(t('runHint'), 'dim')]
    for (const l of lines) chars += l.text.length + 1
    // The ▶ rows first: they are the ones `run` starts, so they come before anything else in the tree.
    for (const c of [...startable.filter(x => x.willRun), ...startable.filter(x => !x.willRun)]) {
      const head: Tone = c.willRun ? 'run' : 'text'
      const row: Line[] = [L(`${c.willRun ? ' ▶' : ' ·'} ${only(c.peer, FOLDER_UNKNOWN)}${tag(c.sessionTag)}`, head), ...rowDetails(c, b.at, head)]
      // The folder on a line of its own: a long path wraps by itself instead of leaving the label alone on a line.
      row.push(L(`${IN}${t('reads')}`), L(`${IN}${c.target}`))
      lines.push(...row)
      for (const l of row) chars += l.text.length + 1
      if (c.willRun) listChars = chars
    }
    blocks.push({ lines })
  }
  if (refused.length > 0) {
    const lines: Line[] = [L(''), L(`${t('refusedHead')} (${refused.length})`, 'head')]
    for (const c of refused) {
      // The reason on the line under the session, in the same colour.
      lines.push(L(` ✗ ${only(c.peer, FOLDER_UNKNOWN)}${tag(c.sessionTag)}`, 'bad'), L(`${IN}${label(c.refusal ?? '')}`, 'bad'), ...rowDetails(c, b.at, 'bad'))
    }
    blocks.push({ lines })
  }
  if (running.length > 0) {
    const lines: Line[] = [L(''), L(`${t('reviewingHead')} (${running.length})`, 'head')]
    for (const c of running) {
      lines.push(L(` … ${only(c.peer, FOLDER_UNKNOWN)}${tag(c.sessionTag)}`, 'text'), ...rowDetails(c, b.at, 'text', valid(c.startedAt) ? [tf('startedAt', when(c.startedAt, b.at))] : []))
    }
    blocks.push({ lines })
  }
  if (b.rows.length > 0) {
    blocks.push({ lines: [L(''), L(`${t('resultsHead')} (${b.rows.length})`, 'head'), ...Ls(t('quoted'), 'dim')] })
    for (const r of b.rows) blocks.push(resultCard(r, b.at))
    const open = b.rows.reduce((n, r) => n + r.needsCheck.length, 0)
    blocks.push({ lines: Ls(tf('checkYourself', open), open > 0 ? 'warn' : 'dim') })
  }
  if (b.candidates.length === 0 && b.rows.length === 0) blocks.push({ lines: [L(''), ...Ls(t('emptyTitle'), 'head'), ...guide()] })
  return { blocks, listChars }
}

/** This session is named once at the top of the map, so its arrows say "this session" without the tag. */
const side = (name: string, self: boolean | undefined, tg: string | undefined) => (self ? t('thisSession') : `${only(name, FOLDER_UNKNOWN)}${tag(tg)}`)

/**
 * One arrow of the map: who asked, ──▶ whom (each side starts its own line, so a long name wraps by itself), when
 * (with "(earlier session)" for an earlier ID of this session), then what came back and what the review found.
 */
function edgeLines(e: MapEdge, ref: number): Line[] {
  const out: Line[] = [L(side(e.from, e.fromSelf, e.fromTag)), L(` ──▶ ${side(e.to, e.toSelf, e.toTag)}`)]
  const asked = [valid(e.sentAt) ? tf('askedAt', when(e.sentAt, ref)) : '', e.old ? t('earlier') : ''].filter(Boolean).join(' ')
  if (asked) out.push(L(`${IN}${asked}`))
  if (e.undelivered) out.push(L(`${IN}${t('notDelivered')}`, 'bad'))
  else if (valid(e.answeredAt)) out.push(L(`${IN}${tf('answeredAt', when(e.answeredAt, ref), valid(e.sentAt) ? e.answeredAt - e.sentAt : null)}`, 'ok'))
  else out.push(L(`${IN}${t('noAnswer')}`, 'warn'))
  // In the answer's colour, as when it ended the answer line (before round 34).
  if (e.inferred && !e.undelivered && valid(e.answeredAt)) out.push(L(`${IN}${t('inferred')}`, 'ok'))
  // The review on a line of its own, in the body colour: its counts carry their own marks.
  if (e.review) out.push(L(`${IN}${t('review')}: ${label(e.review)}`))
  return out
}

export function mapBlocks(m: MapView | null): Block[] {
  if (!m) return [{ lines: [L(t('noMap'), 'dim')] }]
  const top: Line[] = [L(tf('mapHead', when(m.at, m.at)), 'title')]
  if (m.selfTag) top.push(L(tf('thisSessionIs', m.selfTag)))
  const blocks: Block[] = [{ lines: top }]
  if (m.edges.length === 0) blocks.push({ lines: [L(''), ...Ls(t('emptyMap'), 'dim'), ...Ls(t('emptyStep1'), 'dim'), ...Ls(t('emptyStep2'), 'dim')] })
  for (const e of m.edges) blocks.push({ lines: [L(''), ...edgeLines(e, m.at)] })
  if (m.unlinked !== undefined) blocks.push({ lines: [L(''), ...Ls(tf('unlinked', m.unlinked), 'dim')] })
  return blocks
}

const texts = (blocks: Block[]) => blocks.flatMap(b => b.lines.map(l => l.text))

/** The text rows of the brief pane (what tests read), and where the run list ends. */
export function briefLines(b: BriefView | null): { lines: string[]; listChars: number } {
  const { blocks, listChars } = briefBlocks(b)
  return { lines: texts(blocks), listChars }
}

export function mapLines(m: MapView | null): string[] {
  return texts(mapBlocks(m))
}

export async function readBrief($: $): Promise<BriefView | null> {
  return ((await $.state.get(S_BRIEF)).value ?? null) as BriefView | null
}

export async function readMap($: $): Promise<MapView | null> {
  return ((await $.state.get(S_MAP)).value ?? null) as MapView | null
}

/** The brief blocks, and the list id to mark as drawn when the run list fits in the drawn part of the tree. */
export function briefTree(b: BriefView | null): { blocks: Block[]; drawnListId: string | null } {
  const { blocks, listChars } = briefBlocks(b)
  return { blocks, drawnListId: b?.listId && listChars <= TREE_LIMIT ? b.listId : null }
}

export function markDrawn(listId: string, surface: string): void {
  mem.drawnListId = listId
  mem.drawnSurface = surface
}
