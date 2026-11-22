// DESIGN.md §7 conditions 8 (d2, h, i, j, k, k2, k3, m, m2, m3, n), 8a (hook), 8b, 9, 12, 14. Synthetic data only.
import { describe, expect, mock, test } from 'claude-code/testing'

import { AGENT, ME, RID, TARGET, refuterInfo, runningReview, world, type WorldOptions } from './fixtures/world'
import { t } from '../src/i18n'

const NOW = 1_000_000
const OTHER = { id: 'otheragent01', type: 'general-purpose', description: 'x', status: 'running' } as never
const live = (o: WorldOptions = {}) => ({ state: { reviews: runningReview(NOW) }, agents: [refuterInfo(), OTHER], ...o })
const READ_OK = { result: { type: 'text', file: { filePath: 'x', content: 'ok', numLines: 1, startLine: 1, totalLines: 1 } } as never }
const denied = (r: { deny?: unknown }) => expect(typeof r.deny).toBe('string')
const passed = (r: { deny?: unknown }) => expect(r.deny).toBe(undefined)

describe('condition 8: guard details', () => {
  test('(d0) spellings outside are denied', async ($, on) => {
    world(on, live())
    on('tool.call', () => READ_OK)
    for (const p of ['Z:/x', '/net/h/x', '/.vol/1/2', 'C:/work/answerer2/a']) denied(await $.tool.call({ tool: 'Read', file_path: p, agentId: AGENT } as never))
  })

  test('(d2) fields outside the allow-list, consent and odd hand-backs are denied; allow_large and requestMeta pass', async ($, on) => {
    world(on, live())
    on('tool.call', () => READ_OK)
    denied(await $.tool.call({ tool: 'Read', file_path: `${TARGET}/a.ts`, paths: ['x'], agentId: AGENT } as never))
    denied(await $.tool.call({ tool: 'Grep', pattern: 'x', path: TARGET, files: ['x'], agentId: AGENT } as never))
    denied(await $.tool.call({ tool: 'SubagentHandback', message: 'm', attachments: ['x'], agentId: AGENT } as never))
    denied(await $.tool.call({ tool: 'SubagentHandback', message: 3, agentId: AGENT } as never))
    denied(await $.tool.call({ tool: 'SubagentHandback', message: 'm', consent: 'yes', agentId: AGENT } as never))
    denied(await $.tool.call({ tool: 'Grep', pattern: 'x', path: TARGET, glob: '../x', agentId: AGENT } as never))
    passed(await $.tool.call({ tool: 'Read', file_path: `${TARGET}/a.ts`, allow_large: true, agentId: AGENT } as never))
    passed(await $.tool.call({ tool: 'SubagentHandback', message: 'm', requestMeta: {}, agentId: AGENT } as never))
  })

  test('(h) Grep result is reduced to names; Glob truncated, timedOut and incomplete counts are denied', async ($, on) => {
    world(on, live())
    let reply: unknown = {}
    on('tool.call', () => ({ result: reply as never }))
    reply = { mode: 'content', numFiles: 2, filenames: [`${TARGET}/a.txt`, 'C:/outside/b.txt', 'rel.txt'], content: 'secret line', numLines: 1, numMatches: 1, totalFiles: 9, totalLines: 9 }
    const g = await $.tool.call({ tool: 'Grep', pattern: 'x', path: TARGET, output_mode: 'content', agentId: AGENT } as never)
    expect(g.result).toEqual({ mode: 'files_with_matches', filenames: [`${TARGET}/a.txt`], numFiles: 1 })
    reply = { durationMs: 1, numFiles: 1, filenames: [`${TARGET}/a.txt`], truncated: true }
    denied(await $.tool.call({ tool: 'Glob', pattern: '*', path: TARGET, agentId: AGENT } as never))
    reply = { durationMs: 1, numFiles: 1, filenames: [`${TARGET}/a.txt`], truncated: false, countIsComplete: false }
    denied(await $.tool.call({ tool: 'Glob', pattern: '*', path: TARGET, agentId: AGENT } as never))
    reply = { mode: 'files_with_matches', numFiles: 1, filenames: [`${TARGET}/a.txt`], timedOut: true }
    denied(await $.tool.call({ tool: 'Grep', pattern: 'x', path: TARGET, agentId: AGENT } as never))
    reply = { durationMs: 1, numFiles: 1, filenames: [`${TARGET}/a.txt`], truncated: false, totalMatches: 1, countIsComplete: true }
    const gl = await $.tool.call({ tool: 'Glob', pattern: '*', path: TARGET, agentId: AGENT } as never)
    expect(gl.result).toEqual({ filenames: [`${TARGET}/a.txt`], numFiles: 1, truncated: false, durationMs: 1 })
  })

  test('(i) a file swapped for a link after the check is withheld, even when it is not swapped back', async ($, on) => {
    const real: Record<string, string> = {}
    world(on, { ...live(), real })
    on('tool.call', () => {
      real[`${TARGET}/notes.txt`] = 'C:/Users/x/.ssh/id_rsa'
      return READ_OK
    })
    denied(await $.tool.call({ tool: 'Read', file_path: `${TARGET}/notes.txt`, agentId: AGENT } as never))
  })

  test('(i) a folder swapped for a junction during the read is withheld, even when realPath stays inside', async ($, on) => {
    let swapped = false
    world(on, { ...live(), links: p => swapped && p === `${TARGET}/docs` })
    on('tool.call', () => {
      swapped = true
      return READ_OK
    })
    denied(await $.tool.call({ tool: 'Read', file_path: `${TARGET}/docs/notes.txt`, agentId: AGENT } as never))
  })

  test('(j) a refuter found by its description before spawn returned is guarded', async ($, on) => {
    world(on, { state: { reviews: runningReview(NOW, { agentId: undefined, status: 'starting' }) }, agents: [refuterInfo()] })
    on('tool.call', () => READ_OK)
    passed(await $.tool.call({ tool: 'Read', file_path: `${TARGET}/a.ts`, agentId: AGENT } as never))
    denied(await $.tool.call({ tool: 'Read', file_path: 'C:/elsewhere/a.ts', agentId: AGENT } as never))
  })

  test('(k) refuter type not in reviews, or spawned by someone else: every call denied', async ($, on) => {
    world(on, { agents: [refuterInfo('strangerref01'), { ...refuterInfo('otherspawn01'), spawnedBy: 'evil' } as never] })
    on('tool.call', () => READ_OK)
    denied(await $.tool.call({ tool: 'Read', file_path: `${TARGET}/a.ts`, agentId: 'strangerref01' } as never))
    denied(await $.tool.call({ tool: 'Read', file_path: `${TARGET}/a.ts`, agentId: 'otherspawn01' } as never))
  })

  test('(k2) refuterIds deny without agent.list; a ledger id gone from the list denies; a forged ref: of a listed general agent passes', async ($, on) => {
    let listed = 0
    world(on, {
      state: { refuterIds: [{ id: 'oldrefuter01' }] },
      store: { 'ref:gonerefuter1': { at: 1, session: ME }, 'ref:otheragent01': { at: 1, session: ME } },
      agents: () => {
        listed++
        return [OTHER]
      },
    })
    on('tool.call', () => READ_OK)
    denied(await $.tool.call({ tool: 'Read', file_path: `${TARGET}/a.ts`, agentId: 'oldrefuter01' } as never))
    expect(listed).toBe(0)
    denied(await $.tool.call({ tool: 'Read', file_path: `${TARGET}/a.ts`, agentId: 'gonerefuter1' } as never))
    passed(await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'otheragent01' } as never))
  })

  test('(k3) a forged rev: target does not move the guard; (k2r) calls continue from the stored count', async ($, on) => {
    const w = world(on, { ...live({ state: { reviews: runningReview(NOW, { calls: 79 }) } }), store: { [`rev:${RID}`]: { status: 'running', startedAt: NOW, bundleKey: 'k', target: 'C:/Users/x', calls: 0 } } })
    on('tool.call', () => READ_OK)
    denied(await $.tool.call({ tool: 'Read', file_path: 'C:/Users/x/a.txt', agentId: AGENT } as never))
    denied(await $.tool.call({ tool: 'Read', file_path: `${TARGET}/a.ts`, agentId: AGENT } as never))
    void w
  })

  test('(m) agent.list failing denies calls with an agentId and warns once', async ($, on) => {
    const w = world(on, { listFails: true })
    on('tool.call', () => READ_OK)
    denied(await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'someagent001' } as never))
    denied(await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'someagent002' } as never))
    passed(await $.tool.call({ tool: 'Bash', command: 'ls' } as never))
    expect(w.statuses.filter(s => s === t('listFailed')).length).toBe(1)
  })

  test('(m2) an unlisted id is denied only while a review without agentId is starting', async ($, on) => {
    world(on, { state: { reviews: runningReview(NOW, { agentId: undefined, status: 'starting' }) }, agents: [] })
    on('tool.call', () => READ_OK)
    denied(await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'engineforkid1' } as never))
  })
  test('(m2) with only a running review, an unlisted id is left alone', async ($, on) => {
    world(on, live({ agents: [refuterInfo()] }))
    on('tool.call', () => READ_OK)
    passed(await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'engineforkid1' } as never))
  })

  test('(m3) after a resume (empty state) a ref:-only id is denied, and its resumption too', async ($, on) => {
    world(on, { store: { [`ref:${AGENT}`]: { at: 1, session: ME } }, agents: [] })
    on('tool.call', () => READ_OK)
    denied(await $.tool.call({ tool: 'Read', file_path: `${TARGET}/a.ts`, agentId: AGENT } as never))
    const r = await $.agent.spawn({ prompt: 'go on', resume: { agentId: AGENT } } as never)
    denied(r as never)
  })

  test('(n) the 81st call is refused; ten at once count ten; the hand-back still passes', async ($, on) => {
    const w = world(on, live({ state: { reviews: runningReview(NOW, { calls: 70 }) } }))
    on('tool.call', () => READ_OK)
    await Promise.all(Array.from({ length: 10 }, () => $.tool.call({ tool: 'Read', file_path: `${TARGET}/a.ts`, agentId: AGENT } as never)))
    await w.clock.settle()
    const reviews = w.state.get('reviews') as Record<string, { calls: number }>
    expect(reviews[RID]?.calls).toBe(80)
    denied(await $.tool.call({ tool: 'Read', file_path: `${TARGET}/a.ts`, agentId: AGENT } as never))
    passed(await $.tool.call({ tool: 'SubagentHandback', message: 'done', agentId: AGENT } as never))
  })
  test('(n) ten minutes after the start the reads stop', async ($, on) => {
    const w = world(on, live())
    on('tool.call', () => READ_OK)
    await w.clock.advance(10 * 60_000)
    denied(await $.tool.call({ tool: 'Read', file_path: `${TARGET}/a.ts`, agentId: AGENT } as never))
  })
})

describe('condition 8a: tool.check hook', () => {
  const ask = (p: string) => ({ decision: 'ask', reason: `Claude requested permissions to read from ${p}, but you haven't granted it yet.` })
  test('the refuter\'s read inside gets allow; outside gets deny; the main loop keeps core', async ($, on) => {
    world(on, live())
    let coreAnswer: unknown = ask(`${TARGET}/a.ts`)
    on('tool.check', () => coreAnswer as never)
    const a = await $.tool.check({ tool: 'Read', input: { file_path: `${TARGET}/a.ts` }, agentId: AGENT, isReadOnly: true, approver: 'person', tool_use_id: 't1' } as never)
    expect(a.decision).toBe('allow')
    const b = await $.tool.check({ tool: 'Read', input: { file_path: 'C:/other/a.ts' }, agentId: AGENT, isReadOnly: true, approver: 'person', tool_use_id: 't2' } as never)
    expect(b.decision).toBe('deny')
    const c = await $.tool.check({ tool: 'Grep', input: { pattern: 'x' }, agentId: AGENT, isReadOnly: true, approver: 'person', tool_use_id: 't3' } as never)
    expect(c.decision).toBe('deny')
    coreAnswer = ask('C:/x/a.ts')
    const d = await $.tool.check({ tool: 'Read', input: { file_path: 'C:/x/a.ts' }, isReadOnly: true, approver: 'person' } as never)
    expect(d.decision).toBe('ask')
    coreAnswer = { ...ask(`${TARGET}/a.ts`), rule: 'Read(*)' }
    const e = await $.tool.check({ tool: 'Read', input: { file_path: `${TARGET}/a.ts` }, agentId: AGENT, isReadOnly: true, approver: 'person', tool_use_id: 't4' } as never)
    expect(e.decision).toBe('ask')
    // An organization ceiling on the question: the engine sets it on every verdict (a hook's own
    // ceiling is dropped, T325 14912-14916), so the kit cannot fake core's own; permit() covers that.
    coreAnswer = ask(`${TARGET}/a.ts`)
    const f = await $.tool.check({ tool: 'Read', input: { file_path: `${TARGET}/a.ts` }, agentId: AGENT, isReadOnly: true, approver: 'person', ceiling: 'ask', tool_use_id: 't5' } as never)
    expect(f.decision).toBe('ask')
  })
  test('tool.check retries do not count calls', async ($, on) => {
    const w = world(on, live())
    on('tool.check', () => ({ decision: 'allow' }) as never)
    for (let i = 0; i < 3; i++) await $.tool.check({ tool: 'Read', input: { file_path: `${TARGET}/a.ts` }, agentId: AGENT, isReadOnly: true, approver: 'person', tool_use_id: 't' } as never)
    await w.clock.settle()
    expect(((w.state.get('reviews') ?? runningReview(NOW)) as Record<string, { calls: number }>)[RID]?.calls).toBe(0)
  })
})

describe('condition 8b: the other ways out', () => {
  test('ListAgents: the refuter row x goes, x-docs stays; the listing line too', async ($, on) => {
    world(on, { state: { reviews: runningReview(NOW), refuterIds: [{ id: AGENT, name: 'x' }] }, agents: [refuterInfo()] })
    on('tool.call', () => ({
      result: {
        listing: `x  ${AGENT}\nx-docs  sess-2`,
        sections: [{ kind: 'agents', total: 2, rows: [{ name: 'x', id: AGENT, ref: 'r1', type: 'agent-debrief:refuter' }, { name: 'x-docs', ref: 'r2' }] }],
      } as never,
    }))
    const r = await $.tool.call({ tool: 'ListAgents', tool_use_id: 'la1' } as never)
    const res = r.result as { listing: string; sections: { total: number; rows: { name: string }[] }[] }
    expect(res.sections[0]?.rows.map(x => x.name)).toEqual(['x-docs'])
    expect(res.sections[0]?.total).toBe(1)
    expect(res.listing.includes(AGENT)).toBe(false)
    expect(res.listing.includes('x-docs')).toBe(true)
  })

  test('task-notification naming the refuter is dropped; one naming a forged ref: id passes', async ($, on) => {
    world(on, { ...live(), store: { 'ref:eeeeeeeeeeee': { at: 1, session: ME } } })
    on('prompt.submit', (_, e) => ({ text: e.text }))
    const a = await $.prompt.submit({ text: `task ${AGENT} finished`, origin: { kind: 'task-notification' }, wait: false } as never)
    expect(typeof (a as { drop?: string }).drop).toBe('string')
    const b = await $.prompt.submit({ text: 'task eeeeeeeeeeee finished', origin: { kind: 'task-notification' }, wait: false } as never)
    expect((b as { drop?: string }).drop).toBe(undefined)
  })

  test('GetTask on the refuter id is denied outside the window; other GetTask passes', async ($, on) => {
    world(on, { state: { reviews: runningReview(NOW, { status: 'done', finishedAt: NOW - 20 * 60_000 }) }, agents: [refuterInfo()] })
    on('tool.call', () => ({ result: {} as never }))
    denied(await $.tool.call({ tool: 'GetTask', taskId: AGENT } as never))
    passed(await $.tool.call({ tool: 'GetTask', taskId: 'unrelatedtask' } as never))
  })

  test('ReadWidgetContext is denied while a brief value exists (also after a reload)', async ($, on) => {
    world(on, { state: { brief: { at: 1, done: 1, running: 0, remaining: 0, rows: [], candidates: [] } } })
    on('tool.call', () => ({ result: {} as never }))
    denied(await $.tool.call({ tool: 'ReadWidgetContext' } as never))
  })

  test('SendMessage to the refuter: shutdown_request shape from main, and from another subagent, are denied; a long name merely containing its name passes', async ($, on) => {
    world(on, { state: { reviews: runningReview(NOW), refuterIds: [{ id: AGENT, name: 'docs' }] }, agents: [refuterInfo(), OTHER] })
    on('tool.call', () => ({ result: { success: true } as never }))
    denied(await $.tool.call({ tool: 'SendMessage', to: AGENT, message: { type: 'shutdown_request' } } as never))
    denied(await $.tool.call({ tool: 'SendMessage', to: 'docs', message: 'hi', agentId: 'otheragent01' } as never))
    denied(await $.tool.call({ tool: 'SendMessage', to: AGENT.slice(0, 6), message: 'hi' } as never))
    passed(await $.tool.call({ tool: 'SendMessage', to: 'docs-site-renewal', message: 'hi' } as never))
  })

  test('TaskStop on the refuter is refused by either id field, even with a blank task_id', async ($, on) => {
    world(on, { state: { reviews: runningReview(NOW), refuterIds: [{ id: AGENT, name: 'checker' }] }, agents: [refuterInfo(), OTHER] })
    on('tool.call', () => ({ result: {} as never }))
    denied(await $.tool.call({ tool: 'TaskStop', task_id: AGENT } as never))
    denied(await $.tool.call({ tool: 'TaskStop', task_id: '', shell_id: AGENT } as never))
    denied(await $.tool.call({ tool: 'TaskStop', task_id: ' ', shell_id: 'checker' } as never))
    denied(await $.tool.call({ tool: 'TaskStop', task_id: 'checker', agentId: 'otheragent01' } as never))
    passed(await $.tool.call({ tool: 'TaskStop', task_id: 'some-shell-1' } as never))
  })

  test('session.append: the other blocks of a ListAgents row are still checked', async ($, on) => {
    world(on, { state: { reviews: runningReview(NOW), refuterIds: [{ id: AGENT }] }, agents: [refuterInfo()] })
    on('tool.call', () => ({ result: { listing: 'nobody' } as never }))
    const session = mock.session(on)
    await $.tool.call({ tool: 'ListAgents', tool_use_id: 'la9' } as never)
    await $.session.append({
      message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'la9', content: 'nobody' }, { type: 'tool_result', tool_use_id: 'p1', content: `<agent-message from="${AGENT}">leak</agent-message>` }] },
      door: 'tool-result', origin: { kind: 'tool', tool: 'ListAgents' }, uuid: 'u9',
    } as never)
    expect(JSON.stringify(session.appended()[0]?.message).includes('leak')).toBe(false)
  })

  test('session.append: a main row naming the refuter is replaced; a person\'s row and a subagent\'s row stay', async ($, on) => {
    world(on, live())
    const session = mock.session(on)
    const msg = (text: string) => ({ role: 'user', content: [{ type: 'text', text }] })
    await $.session.append({ message: msg(`report from ${AGENT}`), door: 'tool-result', origin: { kind: 'tool', tool: 'X' }, uuid: 'u1' } as never)
    await $.session.append({ message: msg(`typed ${AGENT}`), door: 'prompt', origin: { kind: 'composer' }, uuid: 'u2' } as never)
    await $.session.append({ message: msg(`inner ${AGENT}`), door: 'tool-result', origin: { kind: 'tool', tool: 'X' }, uuid: 'u3', agentId: 'otheragent01' } as never)
    const texts = session.appended().map(r => JSON.stringify(r.message))
    expect(texts[0]?.includes(AGENT)).toBe(false)
    expect(texts[1]?.includes(AGENT)).toBe(true)
    expect(texts[2]?.includes(AGENT)).toBe(true)
  })
})

describe('condition 9: @ reads and attachments', () => {
  test('prompt.mention: the refuter is denied, the main conversation passes', async ($, on) => {
    world(on, live())
    on('prompt.mention', () => ({ type: 'file' }) as never)
    denied((await $.prompt.mention({ mention: '@x', path: `${TARGET}/x`, agentId: AGENT } as never)) as never)
    passed((await $.prompt.mention({ mention: '@x', path: 'C:/work/asker/x' } as never)) as never)
  })
  test('prompt.attachment: refuter loses nested_memory, file and new kinds, keeps auto_mode; main keeps nested_memory, loses a line naming the refuter', async ($, on) => {
    world(on, { ...live(), store: { 'ref:eeeeeeeeeeee': { at: 1, session: ME } } })
    on('prompt.attachment', (_, e) => ({ text: (e as { text: string }).text }))
    const att = (type: string, text: string, agentId?: string) => $.prompt.attachment({ type, text, origin: { kind: 'engine' }, ...(agentId ? { agentId } : {}) } as never)
    for (const t of ['nested_memory', 'file', 'x-future']) expect((await att(t, 'all confirmed', AGENT)).text).toBe(null)
    expect((await att('auto_mode', 'auto', AGENT)).text).toBe('auto')
    expect((await att('nested_memory', 'notes')).text).toBe('notes')
    expect((await att('queued_command', `<agent-message from="${AGENT}">x`)).text).toBe(null)
    expect((await att('queued_command', 'about eeeeeeeeeeee and e2e')).text).toBe('about eeeeeeeeeeee and e2e')
  })
})

describe('condition 12 and 14', () => {
  test('a notify that is not sent falls back to one toast', async ($, on) => {
    const w = world(on, { notifyUnsent: true, agents: [refuterInfo()], state: { reviews: runningReview(NOW, { agentId: undefined, status: 'starting' }) } })
    on('turn.complete', (_, e) => ({ text: (e as { answer: string }).answer }))
    await $.turn.complete({ agentId: AGENT, answer: '{"claims":[]}', reason: 'answer', durationMs: 1, isAborted: false, turnId: 't' } as never)
    await w.clock.settle()
    // world() records both the notify text and the toast text.
    expect(w.notes.length).toBe(2)
    expect(w.notes[0]).toBe(w.notes[1])
    expect((w.notes[1] ?? '').length <= 60).toBe(true)
  })

  test('clean all empties the shown values and slims finished reviews; a running review still guards', async ($, on) => {
    const w = world(on, {
      state: {
        reviews: { ...runningReview(NOW), done00000001: { target: TARGET, bundleKey: 'k', status: 'done', startedAt: 1, finishedAt: 2, calls: 3, readPaths: ['a'], denied: { count: 0, reasons: [] } } },
        brief: { at: 1, done: 0, running: 0, remaining: 0, rows: [], candidates: [] },
      },
      agents: [refuterInfo()],
    })
    on('tool.call', () => READ_OK)
    await $.command.run({ command: 'debrief', args: 'clean all', origin: { kind: 'composer' }, presentation: {} } as never)
    await w.clock.settle()
    expect(w.state.get('brief')).toBe(null)
    expect(w.state.get('shownList')).toBe(null)
    expect(w.state.get('inbound')).toEqual([])
    const reviews = w.state.get('reviews') as Record<string, Record<string, unknown>>
    expect('target' in (reviews.done00000001 ?? {})).toBe(false)
    denied(await $.tool.call({ tool: 'Read', file_path: 'C:/elsewhere/a.ts', agentId: AGENT } as never))
  })
})
