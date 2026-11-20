// The first report rule alone (window closed), the refuter definition, and remaining sub-cases of conditions
// 7, 8, 8b, 11, 12, 14. Synthetic data only.
import { describe, expect, mock, test } from 'claude-code/testing'

import { rewriteRow } from '../src/shield/guards'
import { REFUTER_SPEC, notify } from '../src/verify/run'
import { mem, resetMem } from '../src/verify/state'
import { fakeEngine } from './fixtures/fake-engine'
import { AGENT, ME, PEER, RID, ROOT, TARGET, refuterInfo, runningReview, world } from './fixtures/world'
import { t, tf } from '../src/i18n'
import { lit, withCount } from './fixtures/text'

const NOW = 1_000_000
const MIN = 60_000
const OTHER = { id: 'otheragent01', type: 'general-purpose', description: 'x', status: 'running' } as never
const READ_OK = { result: { type: 'text', file: { filePath: 'x', content: 'ok', numLines: 1, startLine: 1, totalLines: 1 } } as never }
const denied = (r: unknown) => expect(typeof (r as { deny?: unknown }).deny).toBe('string')
const passed = (r: unknown) => expect((r as { deny?: unknown }).deny).toBe(undefined)
const drop = (r: unknown) => (r as { drop?: unknown }).drop
/** A finished review long ago: the window is closed, only the first rule can drop a report. */
const closed = () => runningReview(NOW, { status: 'done', finishedAt: NOW - 30 * MIN })

describe('condition 8b: the first rule alone, with the window closed', () => {
  const report = (id: string, extra: Record<string, unknown> = {}) => ({ text: `<agent-message from="${id}">r</agent-message>`, origin: { kind: 'peer' }, isMeta: true, wait: false, ...extra }) as never

  test('found through refuterIds only', async ($, on) => {
    world(on, { state: { refuterIds: [{ id: 'oldrefuter01' }] }, agents: [] })
    on('prompt.submit', (_, e) => ({ text: e.text }))
    expect(drop(await $.prompt.submit(report('oldrefuter01')))).toBe(t('dropReport'))
  })
  test('found through a rev: agentId only', async ($, on) => {
    world(on, { store: { 'rev:abcdefabcdef': { status: 'done', startedAt: 1, bundleKey: 'k', agentId: 'revagentonly1' } }, agents: [] })
    on('prompt.submit', (_, e) => ({ text: e.text }))
    expect(drop(await $.prompt.submit(report('revagentonly1')))).toBe(t('dropReport'))
  })
  test('found through the agent.list type only, not in reviews', async ($, on) => {
    world(on, { agents: [refuterInfo('strangerref01')] })
    on('prompt.submit', (_, e) => ({ text: e.text }))
    expect(drop(await $.prompt.submit(report('strangerref01')))).toBe(t('dropReport'))
  })
  test('x-future origin, leading whitespace, and a running turn all drop', async ($, on) => {
    world(on, { state: { reviews: closed() }, agents: [refuterInfo()] })
    on('prompt.submit', (_, e) => ({ text: e.text }))
    expect(drop(await $.prompt.submit(report(AGENT, { origin: { kind: 'x-future' } })))).toBe(t('dropReport'))
    expect(drop(await $.prompt.submit({ text: `\n   <agent-message from="${AGENT}">r`, origin: { kind: 'peer' }, isMeta: true, wait: false } as never))).toBe(t('dropReport'))
    expect(drop(await $.prompt.submit(report(AGENT, { turnId: 't1', isMeta: undefined })))).toBe(t('dropReport'))
  })
  test('another subagent\'s report and a peer text with the window closed pass', async ($, on) => {
    world(on, { state: { reviews: closed() }, agents: [refuterInfo(), OTHER] })
    on('prompt.submit', (_, e) => ({ text: e.text }))
    expect(drop(await $.prompt.submit(report('otheragent01')))).toBe(undefined)
    expect(drop(await $.prompt.submit({ text: `<cross-session-message from="a"> mentions ${AGENT} </cross-session-message>`, origin: { kind: 'peer' }, isMeta: true, wait: false } as never))).toBe(undefined)
  })
})

describe('conditions 7 and 14: the definitions registered at session start', () => {
  test('refuter: description, three read tools, CLAUDE.md off, 30 turns, medium effort; the command is debrief', async ($, on) => {
    const w = world(on)
    on('session.start', (_, e) => ({ cwd: (e as { cwd: string }).cwd }) as never)
    await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true } as never)
    const agent = w.registered.find(r => r.kind === 'agent')?.spec as Record<string, unknown>
    expect(typeof agent.description === 'string' && agent.description.length > 0).toBe(true)
    expect(agent.tools).toEqual(['Read', 'Grep', 'Glob'])
    expect(agent.omitClaudeMd).toBe(true)
    expect(agent.maxTurns).toBe(30)
    expect(agent.effort).toBe('medium')
    expect('model' in agent).toBe(false)
    expect('permissionMode' in agent).toBe(false)
    expect((w.registered.find(r => r.kind === 'command')?.spec as { name: string }).name).toBe('debrief')
    expect(REFUTER_SPEC.tools).toEqual(['Read', 'Grep', 'Glob'])
  })
})

describe('condition 8: remaining guard cases', () => {
  test('(c) .e\\u200Dnv and .g\\u200Cit/config are denied; (a) Glob without path gets the target', async ($, on) => {
    world(on, { state: { reviews: runningReview(NOW) }, agents: [refuterInfo()] })
    let sent: Record<string, unknown> = {}
    on('tool.call', (_, e) => {
      sent = e as never
      return { result: { durationMs: 1, numFiles: 0, filenames: [], truncated: false } as never }
    })
    denied(await $.tool.call({ tool: 'Read', file_path: `${TARGET}/.e\u200Dnv`, agentId: AGENT } as never))
    denied(await $.tool.call({ tool: 'Read', file_path: `${TARGET}/.g\u200Cit/config`, agentId: AGENT } as never))
    await $.tool.call({ tool: 'Glob', pattern: '*.ts', agentId: AGENT } as never)
    expect(sent.path).toBe(TARGET)
  })
  test('(e) a stat without realPath is denied; (h) a Grep name whose stat fails is dropped', async ($, on) => {
    world(on, { state: { reviews: runningReview(NOW) }, agents: [refuterInfo()], real: { [`${TARGET}/gone.txt`]: null } })
    on('tool.call', () => ({ result: { mode: 'files_with_matches', numFiles: 2, filenames: [`${TARGET}/gone.txt`, `${TARGET}/ok.txt`] } as never }))
    denied(await $.tool.call({ tool: 'Read', file_path: `${TARGET}/gone.txt`, agentId: AGENT } as never))
    const g = await $.tool.call({ tool: 'Grep', pattern: 'x', path: TARGET, agentId: AGENT } as never)
    expect((g.result as { filenames: string[] }).filenames).toEqual([`${TARGET}/ok.txt`])
  })
  test('(k2r) a running review planted in $.state keeps going: inside passes, outside is denied, rev: is not failed', async ($, on) => {
    const w = world(on, { state: { reviews: runningReview(NOW, { calls: 5 }) }, agents: [refuterInfo()], store: { [`rev:${RID}`]: { status: 'running', startedAt: NOW - 1000, bundleKey: 'k', agentId: AGENT } } })
    on('tool.call', () => READ_OK)
    passed(await $.tool.call({ tool: 'Read', file_path: `${TARGET}/a.ts`, agentId: AGENT } as never))
    denied(await $.tool.call({ tool: 'Read', file_path: 'C:/elsewhere/a.ts', agentId: AGENT } as never))
    await w.clock.settle()
    expect((w.store.get(`rev:${RID}`) as { status: string }).status).toBe('running')
    expect((w.state.get('reviews') as Record<string, { calls: number }>)[RID]?.calls).toBe(7)
  })
})

describe('condition 8b: remaining window cases', () => {
  test('unclassified is dropped in the window; a passed peer text naming the refuter is not rewritten in the transcript', async ($, on) => {
    world(on, { state: { reviews: runningReview(NOW) }, agents: [refuterInfo()] })
    on('session.receive', (_, e) => ({ text: e.text }))
    on('prompt.submit', (_, e) => ({ text: e.text }))
    const session = mock.session(on)
    expect(typeof drop(await $.prompt.submit({ text: 'unplaced text', origin: { kind: 'unclassified' }, isMeta: true, wait: false } as never))).toBe('string')
    const t = `<cross-session-message from="a"> our checker ${AGENT} said fine </cross-session-message>`
    await $.session.receive({ origin: { kind: 'peer' }, text: t } as never)
    expect(drop(await $.prompt.submit({ text: t, origin: { kind: 'peer' }, isMeta: true, wait: false } as never))).toBe(undefined)
    await $.session.append({ message: { role: 'user', content: [{ type: 'text', text: `Another Claude session sent a message: ${t}` }] }, door: 'delivery', origin: { kind: 'peer' }, uuid: 'u1' } as never)
    expect(JSON.stringify(session.appended()[0]?.message).includes('said fine')).toBe(true)
  })
  test('after only /debrief the window closes at 10 minutes (no turn opened)', async ($, on) => {
    const w = world(on, { state: { reviews: runningReview(NOW, { status: 'done', finishedAt: NOW }) } })
    on('prompt.submit', (_, e) => ({ text: e.text }))
    await $.command.run({ command: 'debrief', args: '', origin: { kind: 'composer' }, presentation: {} } as never)
    await w.clock.advance(10 * MIN + 1)
    expect(drop(await $.prompt.submit({ text: 'late peer text', origin: { kind: 'peer' }, isMeta: true, wait: false } as never))).toBe(undefined)
  })
  test('rewriteRow from copies only: a report head is replaced, a plain row stays', () => {
    resetMem()
    mem.loaded = false
    const row = (text: string) => ({ message: { content: [{ type: 'text', text }] }, origin: { kind: 'tool' } })
    expect(rewriteRow(row('<agent-message from="x">secret'), true)).not.toBe(null)
    expect(rewriteRow(row('plain text'), true)).toBe(null)
  })
})

describe('condition 14: the fixed command texts', () => {
  test('"", map, map all, clean and an unknown subcommand answer with their fixed words; map all adds the unlinked count', async ($, on) => {
    world(on, { store: { [`msg:${ME}:10-aaaaaa`]: { kind: 'sent', at: 10, session: ME, cwd: ROOT, toName: 'x', text: 'a request nobody received yet', truncated: false } } })
    const say = async (args: string) => ((await $.command.run({ command: 'debrief', args, origin: { kind: 'composer' }, presentation: {} } as never)) as { text: string }).text
    expect(await say('')).toBe(tf('shown', 0, 0, 0))
    expect(await say('map')).toBe(tf('mapOpened', 1))
    expect(await say('map all')).toBe(tf('mapOpened', 1))
    const ui = await $.ui.mount({ plugin: 'agent-debrief', surface: 'terminal', component: 'Pane', requestId: 'debrief-map', props: { title: 't', isFocused: false, bodyColumns: 120, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} } } as never)
    expect((await ui.find({ type: 'Text', text: lit(tf('unlinked', 1)) })) !== undefined).toBe(true)
    await ui.unmount()
    expect(await say('what')).toBe(t('usage'))
    expect(withCount(tf('cleaned', 987654)).test(await say('clean'))).toBe(true)
  })
})

describe('conditions 11, 12 and 14: remaining cases', () => {
  test('(11) a review past 30 minutes whose answer arrives is stored as failed, not done', async ($, on) => {
    const w = world(on, { state: { reviews: runningReview(NOW, { startedAt: NOW - 31 * MIN }) }, agents: [refuterInfo()], store: { [`rev:${RID}`]: { status: 'running', startedAt: NOW - 31 * MIN, bundleKey: 'k', agentId: AGENT, session: ME } } })
    on('turn.complete', (_, e) => ({ text: (e as { answer: string }).answer }))
    await $.turn.complete({ agentId: AGENT, answer: '{"claims":[]}', reason: 'answer', durationMs: 1, isAborted: false, turnId: 't' } as never)
    await w.clock.settle()
    expect((w.store.get(`rev:${RID}`) as { status: string }).status).toBe('failed')
  })
  test('(12) a notify that rejects falls back to one toast', async () => {
    const f = fakeEngine()
    const toasts: string[] = []
    ;(f.$ as unknown as { ui: Record<string, unknown> }).ui = {
      notify: async () => {
        throw new Error('no channel')
      },
      toast: (t: string) => toasts.push(t),
    }
    await notify(f.$, 'agent-debrief: 검토 끝 ✅1 ❓0 ❌0')
    expect(toasts).toEqual(['agent-debrief: 검토 끝 ✅1 ❓0 ❌0'])
  })
  test('(11) a planted running review finishes done through turn.complete', async ($, on) => {
    const w = world(on, { state: { reviews: runningReview(NOW) }, agents: [refuterInfo()], store: { [`rev:${RID}`]: { status: 'running', startedAt: NOW - 1000, bundleKey: `${ME}|${PEER}|msg:${ME}:1-aaaaaa`, agentId: AGENT } } })
    on('turn.complete', (_, e) => ({ text: (e as { answer: string }).answer }))
    await $.turn.complete({ agentId: AGENT, answer: '{"claims":[]}', reason: 'answer', durationMs: 1, isAborted: false, turnId: 't' } as never)
    await w.clock.settle()
    expect((w.store.get(`rev:${RID}`) as { status: string }).status).toBe('done')
  })
  test('(14) clean all clears the map too and slims finished reviews of readPaths and denied', async ($, on) => {
    const w = world(on, { state: { reviews: { done00000001: { target: TARGET, bundleKey: 'k', status: 'done', startedAt: 1, finishedAt: 2, calls: 3, readPaths: ['a'], denied: { count: 1, reasons: ['폴더 밖'] } } }, map: { at: 1, sessions: 1, edges: [] } } })
    await $.command.run({ command: 'debrief', args: 'clean all', origin: { kind: 'composer' }, presentation: {} } as never)
    await w.clock.settle()
    expect(w.state.get('map')).toBe(null)
    const r = (w.state.get('reviews') as Record<string, Record<string, unknown>>).done00000001 ?? {}
    expect('readPaths' in r || 'denied' in r || 'target' in r).toBe(false)
  })
})
