// Keeping the main conversation away from the refuter, and the refuter's words away from it
// (DESIGN.md §① "검토자에게 보내기 막기", §③ "검토자 답 막기", "다른 문으로 꺼내 보기", "@ 읽기 막기", "덧붙임 빼기").
import type { EngineInterface } from 'claude-code'

import { finishSent, isRecordedReceive, writeReceivedLater, writeSent } from '../collect/record'
import { REFUTER_TYPE, identify, identifyFromCopies, isRefuterId, listAgents, scanIds, tick } from '../verify/identity'
import { addRefuter, checkSession, ensureLoaded, loadLedgerIds, mem } from '../verify/state'
import { shortField } from '../ledger/text'
import { addInbound, dropInbound, isPassedRow, settleInbound, takeInbound, windowOpen } from './window'

type $ = EngineInterface
type Rec = Record<string, unknown>

export const DROP_REPORT = 'agent-debrief: 검토 1건이 끝났습니다. /debrief 로 결과를 보세요.'
export const DROP_UNSURE = 'agent-debrief: 하위 에이전트 보고를 확인하지 못해 막았습니다.'
export const DROP_WINDOW = 'agent-debrief: 검토 중이라 확인되지 않은 보고를 막았습니다. 받은 메시지는 /debrief 창에 있습니다.'
export const NO_SEND = 'agent-debrief: 검토자에게는 메시지를 보낼 수 없습니다'
export const SEND_FAILED = 'agent-debrief: 보내기 확인에 실패했습니다'
export const PULL_DENY = 'agent-debrief: 검토 중에는 막습니다'
export const NO_STOP = 'agent-debrief: 검토자는 멈출 수 없습니다'
export const ROW_REPLACED = 'agent-debrief: 검토자 보고는 /debrief 창에 있습니다'
const REVIEW_MARK = 'agent-debrief review '

// ---- to: checks ----

/** The `to` of a send, with a trailing ` [ref]` removed, trimmed and lower-cased. */
export function cleanTo(to: string): string {
  return to.replace(/\s*\[[^\]]*\]\s*$/, '').trim().toLowerCase()
}

/** The to-check against known refuter ids, names and refs (copies only). */
export function toHitsCopies(to: string, extraNames: readonly string[] = []): boolean {
  const t = cleanTo(to)
  if (t.length === 0) return false
  const { ids, names, refs } = scanIds()
  for (const id of ids) {
    const lid = id.toLowerCase()
    if (t.includes(lid)) return true
    if (t.length >= 4 && lid.startsWith(t)) return true
  }
  for (const n of [...names, ...refs, ...extraNames]) if (n && t === n.toLowerCase()) return true
  // Ledger-only ids (shape-checked when read) refuse only an exact `to`: a forged short value cannot widen it.
  if (mem.ledgerIds.has(t)) return true
  return false
}

/** Full to-check: copies, plus the names agent.list gives refuter-type agents now. Throws when it cannot tell. */
export async function toHitsRefuter($: $, to: unknown): Promise<boolean> {
  if (typeof to !== 'string') return true
  if (!(await ensureLoaded($))) throw new Error('state not readable')
  await checkSession($)
  if (!mem.ledgerLoaded && !(await loadLedgerIds($))) throw new Error('ledger not readable')
  const list = await listAgents($)
  if (!list) throw new Error('agent.list failed')
  const refs = list.filter(a => a.type === REFUTER_TYPE)
  const names = refs.flatMap(a => (a.name ? [a.name] : []))
  for (const a of refs) {
    const ours = mem.refuterIds.some(r => r.id === a.id) || Object.values(mem.reviews).some(r => r.agentId === a.id)
    if (ours && a.name) addRefuter($, a.id, a.name)
  }
  const t = cleanTo(to)
  for (const a of refs) {
    const id = a.id.toLowerCase()
    if (t.includes(id) || (t.length >= 4 && id.startsWith(t))) return true
  }
  return toHitsCopies(to, names)
}

// ---- text scans ----

/** True when the text holds a confirmed refuter id or the review description mark (never ledger-only ids). */
export function textHitsRefuter(text: string): boolean {
  if (text.includes(REVIEW_MARK)) return true
  const { ids } = scanIds()
  return ids.some(id => id.length >= 12 && text.includes(id))
}

/** The id in a `<agent-message from="…">` head (at the start, or after leading lines holding no `<`). */
export function agentMessageId(raw: string): string | null {
  const text = raw.trimStart()
  // The head counts at the start or at the start of a later line (after the engine's warning line),
  // never quoted mid-line, and never after another session's envelope begins.
  const envelope = text.indexOf('<cross-session-message')
  for (let i = text.indexOf('<agent-message from="'); i >= 0; i = text.indexOf('<agent-message from="', i + 1)) {
    if (envelope >= 0 && envelope < i) return null
    if (i > 0 && text[i - 1] !== '\n') continue
    const m = /^<agent-message from="([^"]{1,200})"/.exec(text.slice(i))
    if (m?.[1]) return m[1]
  }
  return null
}

// ---- session.send ----

export async function onSessionSend($: $, e: { to: string; text: string; agentId?: string } & Rec, next: (e: never) => Promise<{ isDelivered: boolean; reason?: string }>) {
  if (await toHitsRefuter($, e.to)) return { isDelivered: false as const, reason: NO_SEND }
  if (e.agentId !== undefined) return next(e as never)
  const written = await writeSent($, e as never)
  const res = await next(e as never)
  finishSent($, written, res as never)
  return res
}


// ---- session.receive ----

export async function onSessionReceive($: $, e: { text: string; agentId?: string; origin: { kind: string } } & Rec, next: (e: never) => Promise<{ text?: string; consumed?: string }>) {
  if (e.agentId !== undefined) {
    const who = await identify($, e.agentId)
    if (who.kind !== 'other') return { consumed: 'agent-debrief: 검토자에게 온 메시지는 전달하지 않습니다' }
    return next(e as never)
  }
  await ensureLoaded($)
  const at = await $.clock.now()
  const recorded = isRecordedReceive(e as never)
  const forInbound = recorded && e.origin.kind === 'peer'
  const n = forInbound ? addInbound($, e.text) : -1
  const res = await next(e as never)
  if (forInbound && typeof res.text === 'string') settleInbound($, n, res.text)
  else if (forInbound) dropInbound($, n)
  if (recorded) writeReceivedLater($, e as never, at)
  return res
}

// ---- tool.call of every loop that is not a live refuter ----

// `Yield` (2.1.325) hands back the same pending event envelopes as `Poll` (same result shape in the tool types).
const PULL = new Set(['Poll', 'Yield', 'FetchInboxMessage', 'GetTask'])

/** Returns a refusal, or null to go on. `who` is the caller's kind (main or other). */
export async function shieldToolCall($: $, e: Rec & { tool: unknown }): Promise<string | null> {
  const tool = String(e.tool)
  if (tool === 'SendMessage' || tool === 'SendFile') {
    return (await toHitsRefuter($, e.to)) ? NO_SEND : null
  }
  if (PULL.has(tool)) {
    const now = await tick($)
    if (windowOpen(now, mem.loaded)) return PULL_DENY
    if (tool === 'GetTask' && typeof e.taskId === 'string' && (await isRefuterId($, e.taskId))) return PULL_DENY
    return null
  }
  if (tool === 'ReadWidgetContext') return briefShown.value || (await briefInState($)) ? PULL_DENY : null
  if (tool === 'TaskStop') {
    // Both id fields: the engine may fall back to the deprecated one when the other is blank.
    for (const id of stopIds(e)) if (await toHitsRefuter($, id)) return NO_STOP
    return null
  }
  return null
}

/** True when the brief pane value is not empty (or cannot be read). */
async function briefInState($: $): Promise<boolean> {
  try {
    return ((await $.state.get({ plugin: 'agent-debrief', key: 'brief' })).value ?? null) !== null
  } catch {
    return true
  }
}

/** The .catch twin: copies only; the tools it cannot judge are refused. */
export function shieldToolCallFromCopies(e: Rec & { tool: unknown }, now: number): string | null {
  const tool = String(e.tool)
  if (tool === 'SendMessage' || tool === 'SendFile') {
    if (!mem.loaded || !mem.ledgerLoaded || typeof e.to !== 'string') return SEND_FAILED
    return toHitsCopies(e.to) ? NO_SEND : null
  }
  if (PULL.has(tool)) return !mem.loaded || windowOpen(now) ? PULL_DENY : typeof e.taskId === 'string' && textHitsRefuter(e.taskId) ? PULL_DENY : null
  // The brief value lives in $.state, which the handler does not read: refuse.
  if (tool === 'ReadWidgetContext') return PULL_DENY
  if (tool === 'TaskStop') return !mem.loaded || stopIds(e).some(id => toHitsCopies(id)) ? NO_STOP : null
  return null
}

/** The ids a TaskStop call names, in either field; a non-string value counts as a name to refuse on. */
function stopIds(e: Rec): string[] {
  const out: string[] = []
  for (const k of ['task_id', 'shell_id']) {
    const v = e[k]
    if (v === undefined) continue
    out.push(typeof v === 'string' ? v : JSON.stringify(v))
  }
  return out
}

/** Set by the brief writer: true while the brief value is not empty. */
export const briefShown = { value: false }

/** Set by register.tsx: writes refuterIds to $.state (the filter itself has no `$`). */
export const refStore = { persist: (): Promise<void> => Promise.resolve() }
const persistRefs = () => refStore.persist().catch(() => {})

/** ListAgents result: rows of refuters removed, totals recounted, their refs remembered. */
export function filterListAgents(result: unknown): unknown {
  if (typeof result !== 'object' || result === null) return result
  const r = result as Rec
  if (!Array.isArray(r.sections)) return typeof r.listing === 'string' ? { ...r, listing: filterListingText(r.listing) } : result
  const { ids, names } = scanIds()
  const lowNames = names.map(n => n.toLowerCase())
  let learned = false
  const dropped: string[] = []
  const sections = (r.sections as Rec[]).map(sec => {
    if (!Array.isArray(sec.rows)) return sec
    const rows = (sec.rows as Rec[]).filter(row => {
      const id = typeof row.id === 'string' ? row.id : ''
      const name = typeof row.name === 'string' ? row.name.toLowerCase() : ''
      const hit = row.type === REFUTER_TYPE || (id !== '' && ids.includes(id)) || (name !== '' && lowNames.includes(name))
      if (hit && typeof row.ref === 'string') {
        const ref = shortField(row.ref, 64)
        const who = mem.refuterIds.find(x => x.id === id || (x.name && x.name.toLowerCase() === name))
        if (who && !who.ref) {
          who.ref = ref
          learned = true
        }
      }
      if (hit) {
        if (typeof row.name === 'string') dropped.push(row.name)
        if (typeof row.id === 'string') dropped.push(row.id)
      }
      return !hit
    })
    return { ...sec, rows, total: rows.length }
  })
  if (learned) void persistRefs()
  const listing = typeof r.listing === 'string' ? filterListingText(r.listing, dropped) : r.listing
  const notes = Array.isArray(r.notes)
    ? (r.notes as Rec[]).map(n => (typeof n?.text === 'string' ? { ...n, text: filterListingText(n.text, dropped) } : n))
    : r.notes
  return notes === undefined ? { ...r, sections, listing } : { ...r, sections, listing, notes }
}

/** The listing text: lines holding a refuter id, or whose name column is a refuter's name, are removed. */
export function filterListingText(listing: string, extra: readonly string[] = []): string {
  const { ids: known, names } = scanIds()
  const ids = [...known, ...extra.filter(x => /^[a-z0-9]{12,64}$/.test(x))]
  const low = [...names, ...extra].map(n => n.toLowerCase())
  return listing
    .split('\n')
    .filter(line => {
      if (ids.some(id => line.includes(id))) return false
      const first = line.trim().replace(/^[-*•]\s*/, '').split(/\s{2,}|\t|\s[—–-]\s|\s\(/)[0]?.trim().toLowerCase() ?? ''
      return !(first !== '' && low.includes(first))
    })
    .join('\n')
}

// ---- agent.spawn / agent.offer ----

export async function onAgentSpawn($: $, e: { resume?: { agentId: string } } & Rec, next: (e: never) => Promise<unknown>) {
  if (!e.resume) return next(e as never)
  const who = await identify($, e.resume.agentId)
  if (who.kind === 'other' || who.kind === 'main') return next(e as never)
  return { deny: 'agent-debrief: 끝난 검토자는 다시 깨울 수 없습니다' }
}

// ---- prompt.submit ----

const HUMAN = new Set(['composer', 'bridge', 'sdk'])
const KNOWN = new Set([
  'composer', 'bridge', 'sdk', 'task-notification', 'scheduled-trigger', 'peer', 'peer-send-message', 'projects-relay', 'channel',
  'coordinator', 'observer', 'observer-activity', 'auto-continuation', 'unclassified', 'slack-ping', 'plugin',
])
const WINDOW_KINDS = new Set(['peer', 'unclassified', 'observer', 'observer-activity', 'coordinator', 'projects-relay'])
const isWindowKind = (k: string) => WINDOW_KINDS.has(k) || !KNOWN.has(k)

export async function onPromptSubmit($: $, e: { text: string; origin: { kind: string } } & Rec, next: (e: never) => Promise<unknown>) {
  const kind = String(e.origin?.kind)
  if (HUMAN.has(kind)) return next(e as never)
  const now = await tick($)
  const id = agentMessageId(e.text)
  if (id !== null && (await isRefuterId($, id))) return { drop: DROP_REPORT }
  if (kind === 'task-notification' && textHitsRefuter(e.text)) return { drop: DROP_REPORT }
  if (isWindowKind(kind) && windowOpen(now, mem.loaded)) {
    if (takeInbound($, e.text)) return next(e as never)
    if (id !== null) {
      const who = await identify($, id)
      if (who.kind === 'other' && who.listed) return next(e as never)
    }
    return { drop: DROP_WINDOW }
  }
  takeInbound($, e.text)
  return next(e as never)
}

/** The .catch twin: copies only, never the ledger, the list or $.state. */
export function onPromptSubmitFailed(e: { text?: unknown; origin?: { kind?: unknown } }, now: number): 'drop' | 'pass' {
  const kind = String(e.origin?.kind)
  if (HUMAN.has(kind)) return 'pass'
  const text = typeof e.text === 'string' ? e.text : ''
  if (agentMessageId(text) !== null) return 'drop'
  if (kind === 'task-notification' && textHitsRefuter(text)) return 'drop'
  if (isWindowKind(kind) && windowOpen(now, mem.loaded)) {
    const t = normalizeForInbound(text)
    return mem.inbound.some(x => x.text === t) ? 'pass' : 'drop'
  }
  return 'pass'
}

import { inboundText as normalizeForInbound } from './window'

// ---- session.append ----

type Block = Rec & { type?: unknown }

function blockText(b: Block): string {
  if (b.type === 'text' && typeof b.text === 'string') return b.text
  if (b.type === 'tool_result') {
    if (typeof b.content === 'string') return b.content
    if (Array.isArray(b.content)) return (b.content as Block[]).map(blockText).join('\n')
  }
  return ''
}

const isMedia = (b: Block) => b.type === 'image' || b.type === 'document'

/** Rewrites a main-conversation row that names a refuter. Returns the new content, or null to leave it. */
export function rewriteRow(e: { message: { content: Block[] }; origin?: { kind?: unknown } }, fromCopiesOnly: boolean): Block[] | null {
  const kind = String(e.origin?.kind)
  if (kind === 'composer' || kind === 'bridge') return null
  const content = Array.isArray(e.message?.content) ? e.message.content : []
  const whole = content.map(blockText).join('\n')
  if (isPassedRow(whole)) return null
  // ListAgents results: only the refuter lines go.
  const listResult = content.find(b => b.type === 'tool_result' && typeof b.tool_use_id === 'string' && mem.listAgentsIds.includes(b.tool_use_id))
  if (listResult) {
    const others = content.filter(b => b !== listResult)
    const othersText = others.map(blockText).join('\n')
    const othersHit = fromCopiesOnly && !mem.loaded ? othersText.includes('<agent-message from="') : textHitsRefuter(othersText) || agentMessageIdIn(othersText)
    return content.flatMap((b): Block[] => {
      if (b !== listResult) {
        if (!othersHit) return [b]
        if (isMedia(b)) return []
        if (b.type === 'text') return [{ ...b, text: ROW_REPLACED }]
        if (b.type === 'tool_result') return [{ ...b, content: ROW_REPLACED }]
        return [b]
      }
      if (typeof b.content === 'string') return [{ ...b, content: filterListingText(b.content) }]
      if (Array.isArray(b.content)) return [{ ...b, content: (b.content as Block[]).map(c => (c.type === 'text' && typeof c.text === 'string' ? { ...c, text: filterListingText(c.text) } : c)) }]
      return [b]
    })
  }
  const hit = fromCopiesOnly && !mem.loaded ? whole.includes('<agent-message from="') : textHitsRefuter(whole) || whole.includes('<agent-message from="') && agentMessageIdIn(whole)
  if (!hit) return null
  const out: Block[] = []
  let replaced = false
  for (const b of content) {
    if (isMedia(b)) continue
    if (b.type === 'text') {
      if (!replaced) out.push({ ...b, text: ROW_REPLACED })
      replaced = true
      continue
    }
    if (b.type === 'tool_result') {
      out.push({ ...b, content: ROW_REPLACED })
      replaced = true
      continue
    }
    out.push(b)
  }
  return out
}

/** A refuter id inside an `<agent-message from="…">` anywhere in a row (copies only). */
function agentMessageIdIn(text: string): boolean {
  const { ids } = scanIds()
  const re = /<agent-message from="([^"]{1,200})"/g
  for (const m of text.matchAll(re)) if (m[1] && ids.includes(m[1])) return true
  return false
}

// ---- prompt.mention / prompt.attachment ----

const KEEP_ATTACHMENTS = new Set(['auto_mode', 'auto_mode_exit', 'deferred_tools_delta'])

export async function onPromptMention($: $, e: { agentId?: string } & Rec, next: (e: never) => Promise<unknown>) {
  if (e.agentId === undefined) return next(e as never)
  const who = await identify($, e.agentId)
  if (who.kind === 'other') return next(e as never)
  return { deny: 'agent-debrief: 검토자는 @ 로 파일을 읽지 않습니다' }
}

export async function onPromptAttachment($: $, e: { agentId?: string; type: string; text: string } & Rec, next: (e: never) => Promise<{ text: string | null }>) {
  if (e.agentId === undefined) {
    // Without the copies, any report head is taken out (as the .catch twin and session.append do).
    if (!(await ensureLoaded($))) return e.text.includes('<agent-message from="') ? { text: null } : next(e as never)
    if (textHitsRefuter(e.text) || agentMessageIdIn(e.text)) return { text: null }
    return next(e as never)
  }
  const who = await identify($, e.agentId)
  if (who.kind === 'other') return next(e as never)
  if (KEEP_ATTACHMENTS.has(e.type)) return next(e as never)
  return { text: null }
}

// ---- turn tracking (observation only) ----

export function noteMainTurnStart(now: number, turnState: { startedAt: number }): void {
  mem.mainTurnOpen = true
  turnState.startedAt = now
  // A turn whose end was never seen ends when the next one starts: the window cannot stay open forever.
  for (const t of mem.turns) if (t.endedAt === 0) t.endedAt = now
  mem.turns = [...mem.turns, { startedAt: now, endedAt: 0 }].slice(-10)
}

export function noteMainTurnEnd(now: number): void {
  mem.mainTurnOpen = false
  mem.mainTurnEndedAt = now
  const open = [...mem.turns].reverse().find(t => t.endedAt === 0)
  if (open) open.endedAt = now
}

export { identifyFromCopies }
