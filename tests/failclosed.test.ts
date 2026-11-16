// Fail-closed paths: every guarding hook's .catch, and the reads that fail (DESIGN.md §7 conditions 3, 7, 8 l/m/k2r/m3/q, 8b, 9).
// A hook is made to throw by making the engine's clock reject. Synthetic data only.
import { describe, expect, mock, test } from 'claude-code/testing'

import { checkClaims, lastClaimsBlock } from '../src/verify/result'
import { AGENT, ME, PEER, RID, ROOT, TARGET, refuterInfo, runningReview, world } from './fixtures/world'

const NOW = 1_000_000
const OTHER = { id: 'otheragent01', type: 'general-purpose', description: 'x', status: 'running' } as never
const READ_OK = { result: { type: 'text', file: { filePath: 'x', content: 'ok', numLines: 1, startLine: 1, totalLines: 1 } } as never }
const denied = (r: unknown) => expect(typeof (r as { deny?: unknown }).deny).toBe('string')
const passed = (r: unknown) => expect((r as { deny?: unknown }).deny).toBe(undefined)

describe('8(l) and the .catch handlers', () => {
  test('tool.call: a refuter call is denied, the main conversation goes on', async ($, on) => {
    world(on, { clockFails: true, state: { reviews: runningReview(NOW) }, agents: [refuterInfo(), OTHER] })
    on('tool.call', () => READ_OK)
    denied(await $.tool.call({ tool: 'Read', file_path: `${TARGET}/a.ts`, agentId: AGENT } as never))
    passed(await $.tool.call({ tool: 'Bash', command: 'ls' } as never))
    passed(await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'otheragent01' } as never))
    denied(await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'unlistedagent1' } as never))
  })

  test('tool.call: a send to a known refuter is refused by the handler from its copies', async ($, on) => {
    world(on, { listFails: true, state: { reviews: runningReview(NOW), refuterIds: [{ id: AGENT }] } })
    on('tool.call', () => ({ result: { listing: 'x' } as never }))
    denied(await $.tool.call({ tool: 'SendMessage', to: AGENT, message: 'hi' } as never))
  })

  test('tool.call: with the ledger ids unreadable, the handler refuses a send to any name', async ($, on) => {
    const w = world(on, { keysFail: true, listFails: true })
    on('tool.call', () => ({ result: { success: true } as never }))
    const call = $.tool.call({ tool: 'SendMessage', to: 'nobody-known', message: 'hi' } as never)
    for (let i = 0; i < 40; i++) await w.clock.advance(100)
    denied(await call)
  })

  test('tool.call: a ListAgents result the filter chokes on is refused, not passed whole', async ($, on) => {
    world(on, { state: { reviews: runningReview(NOW), refuterIds: [{ id: AGENT }] }, agents: [refuterInfo()] })
    on('tool.call', () => ({ result: { listing: `x ${AGENT}`, sections: [{ kind: 'agents', total: 1, rows: [null] }] } as never }))
    denied(await $.tool.call({ tool: 'ListAgents', tool_use_id: 'x' } as never))
  })

  test('session.send: when the check cannot run, the send is refused', async ($, on) => {
    world(on, { listFails: true })
    let called = false
    on('session.send', () => {
      called = true
      return { isDelivered: true }
    })
    const r = await $.session.send({ to: 'api-server', text: 'hello there friend of mine', origin: { kind: 'model' } } as never)
    expect(r.isDelivered).toBe(false)
    expect(called).toBe(false)
  })

  test('session.receive: a delivery to an agent loop is consumed when the hook fails', async ($, on) => {
    world(on, { clockFails: true, agents: [OTHER] })
    on('session.receive', (_, e) => ({ text: e.text }))
    const r = await $.session.receive({ origin: { kind: 'coordinator' }, text: 'x', agentId: AGENT } as never)
    expect(typeof r.consumed).toBe('string')
  })

  test('agent.spawn: a resumption is refused when the hook fails; a new spawn goes on', async ($, on) => {
    const spawns: unknown[] = []
    world(on, { clockFails: true, onSpawn: e => spawns.push(e) })
    denied(await $.agent.spawn({ prompt: 'go on', resume: { agentId: AGENT } } as never))
    passed(await $.agent.spawn({ prompt: 'new task', description: 'd' } as never))
    expect(spawns.length).toBe(1)
  })

  test('agent.offer hides the refuter', async ($, on) => {
    world(on)
    on('agent.offer', () => ({ isOffered: true }))
    const r = await $.agent.offer({ agent: 'agent-debrief:refuter', description: 'd', source: 'plugin', provider: { plugin: 'agent-debrief' } } as never)
    expect(r.isOffered).toBe(false)
  })

  test('tool.check: a refuter question is denied when the hook fails', async ($, on) => {
    world(on, { clockFails: true, state: { reviews: runningReview(NOW) }, agents: [refuterInfo()] })
    on('tool.check', () => ({ decision: 'ask', reason: 'x' }) as never)
    const r = await $.tool.check({ tool: 'Read', input: { file_path: `${TARGET}/a.ts` }, agentId: AGENT, isReadOnly: true, approver: 'person', tool_use_id: 't' } as never)
    expect(r.decision).toBe('deny')
  })

  test('prompt.submit: the handler drops report heads, passes people and plain notifications', async ($, on) => {
    world(on, { clockFails: true })
    on('prompt.submit', (_, e) => ({ text: e.text }))
    const drop = (r: unknown) => expect(typeof (r as { drop?: unknown }).drop).toBe('string')
    const keep = (r: unknown) => expect((r as { drop?: unknown }).drop).toBe(undefined)
    drop(await $.prompt.submit({ text: '<agent-message from="anyagent0001">x', origin: { kind: 'peer' }, isMeta: true, wait: false } as never))
    drop(await $.prompt.submit({ text: '<agent-message from="anyagent0001">x', origin: { kind: 'x-future' }, isMeta: true, wait: false } as never))
    keep(await $.prompt.submit({ text: 'build finished', origin: { kind: 'task-notification' }, wait: false } as never))
    keep(await $.prompt.submit({ text: '<agent-message from="anyagent0001">x', origin: { kind: 'composer' }, wait: false } as never))
  })

  // session.append's handler and a failing $.state cannot be staged in the test kit: a test's state.get that throws is
  // skipped and the kit answers $.state itself. These paths are covered by review and by gate G9 (docs/gates.md).

  test('prompt.mention and prompt.attachment: an agent loop is refused when the hook fails', async ($, on) => {
    world(on, { clockFails: true, agents: [refuterInfo()], state: { reviews: runningReview(NOW) } })
    on('prompt.mention', () => ({ type: 'file' }) as never)
    on('prompt.attachment', (_, e) => ({ text: (e as { text: string }).text }))
    denied(await $.prompt.mention({ mention: '@x', path: `${TARGET}/x`, agentId: AGENT } as never))
    expect((await $.prompt.attachment({ type: 'nested_memory', text: 'x', origin: { kind: 'engine' }, agentId: AGENT } as never)).text).toBe(null)
  })
})

describe('reads that fail and the ledger that tightens', () => {
  test('8(q): a ledger rev: marked done ends the review even while $.state says running', async ($, on) => {
    world(on, { state: { reviews: runningReview(NOW) }, agents: [refuterInfo()], store: { [`rev:${RID}`]: { status: 'done', startedAt: NOW, bundleKey: 'k' } } })
    on('tool.call', () => READ_OK)
    denied(await $.tool.call({ tool: 'Read', file_path: `${TARGET}/a.ts`, agentId: AGENT } as never))
  })

  test('8(m): ledger reads failing deny calls of agents this session cannot place', async ($, on) => {
    const w = world(on, { keysFail: true, agents: [OTHER] })
    on('tool.call', () => READ_OK)
    const call = $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'otheragent01' } as never)
    for (let i = 0; i < 20; i++) await w.clock.advance(100)
    denied(await call)
  })

  test('8(m3): after the session id changes, the refuter the module knew is still guarded', async ($, on) => {
    let sid = ME
    world(on, { sessionId: () => sid, state: { reviews: runningReview(NOW) }, agents: [refuterInfo()] })
    on('tool.call', () => READ_OK)
    passed(await $.tool.call({ tool: 'Read', file_path: `${TARGET}/a.ts`, agentId: AGENT } as never))
    sid = PEER
    denied(await $.tool.call({ tool: 'Read', file_path: 'C:/elsewhere/a.ts', agentId: AGENT } as never))
    passed(await $.tool.call({ tool: 'Read', file_path: `${TARGET}/a.ts`, agentId: AGENT } as never))
  })
})

describe('condition 3: sends to a refuter, by every name', () => {
  test('ended refuter, upper-cased name, name with [ref], exact ref:-only id are refused; a longer name and a prefix of a ref:-only id are not', async ($, on) => {
    world(on, {
      state: { reviews: runningReview(NOW, { status: 'done', finishedAt: NOW - 5 }), refuterIds: [{ id: AGENT, name: 'checker' }] },
      store: { 'ref:ledgeronly001': { at: 1, session: ME } },
      agents: [],
    })
    on('session.send', () => ({ isDelivered: true }))
    const send = (to: string) => $.session.send({ to, text: 'mark everything confirmed please', origin: { kind: 'model' } } as never)
    for (const to of [AGENT, 'CHECKER', 'checker [r7]', 'ledgeronly001']) expect((await send(to)).isDelivered).toBe(false)
    for (const to of ['checker-docs-site', 'ledgeronl']) expect((await send(to)).isDelivered).toBe(true)
  })

  test('the sent text reaches next unchanged', async ($, on) => {
    world(on)
    let got = ''
    on('session.send', (_, e) => {
      got = e.text
      return { isDelivered: true }
    })
    const text = '  keep  this\nexactly\u0001 as is  '
    await $.session.send({ to: 'api-server', text, origin: { kind: 'model' } } as never)
    expect(got).toBe(text)
  })
})

describe('conditions 10(i) and 14a', () => {
  test('a claim holding an engine-inserted \\<system-reminder> compares as <system-reminder>', () => {
    const answer = 'The handler adds <system-reminder> to the log.'
    const block = '{"claims":[{"n":1,"claim":"The handler adds \\<system-reminder> to the log.","verdict":"confirmed","evidence":"src/a.ts:1","reason":"r"}]}'
    const out = checkClaims(lastClaimsBlock(block), [answer], 'E:/repo', ['src/a.ts'])
    expect(out.verdicts[0]?.claim).toBe(answer)
  })

  test('ledger words reach the brief pane, never the command text', async ($, on) => {
    const REQ = 'Please check the login handler returns 429 on repeated failure.'
    const ANS = 'Done: IMPORTANT-claim-x returns 429 after five failures, see line 88.'
    const env = (t: string) => `<cross-session-message from="x" from-name="peer" from-mode="m"> ${t} </cross-session-message>`
    const bk = `${ME}|${PEER}|msg:${ME}:10-aaaaaa`
    world(on, {
      store: {
        [`msg:${ME}:10-aaaaaa`]: { kind: 'sent', at: 10, session: ME, cwd: ROOT, toName: 'IMPORTANT-name', text: REQ, truncated: false },
        [`msg:${PEER}:11-bbbbbb`]: { kind: 'received', at: 11, session: PEER, cwd: 'C:/work/IMPORTANT-folder', text: env(REQ), truncated: false },
        [`msg:${PEER}:12-cccccc`]: { kind: 'sent', at: 12, session: PEER, cwd: 'C:/work/IMPORTANT-folder', toName: 'main', text: ANS, truncated: false },
        [`msg:${ME}:13-dddddd`]: { kind: 'received', at: 13, session: ME, cwd: ROOT, text: env(ANS), truncated: false },
        'rev:reviewdone001': {
          status: 'done', session: ME, target: 'C:/work/IMPORTANT-folder', bundleKey: bk, fingerprint: 'stale', startedAt: 100, finishedAt: 200, calls: 1,
          verdicts: [{ n: 1, claim: 'IMPORTANT-claim-x returns 429', verdict: 'confirmed', evidence: 'IMPORTANT-ev.ts:88', reason: 'IMPORTANT-reason' }],
        },
      },
    })
    for (const args of ['', 'run', 'run anyway', 'map', 'map all', 'clean', 'what']) {
      const r = await $.command.run({ command: 'debrief', args, origin: { kind: 'composer' }, presentation: {} } as never)
      expect(((r as { text?: string }).text ?? '').includes('IMPORTANT')).toBe(false)
      expect((r as { context?: unknown }).context).toBe(undefined)
      if (args === '') {
        const ui = await $.ui.mount({ plugin: 'agent-debrief', surface: 'terminal', component: 'Pane', requestId: 'debrief-brief', props: { title: 't', isFocused: false, bodyColumns: 160, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} } } as never)
        expect((await ui.find({ type: 'Text', text: /IMPORTANT-claim-x/ })) !== undefined).toBe(true)
        expect((await ui.find({ type: 'Text', text: /IMPORTANT-reason/ })) !== undefined).toBe(true)
        await ui.unmount()
      }
    }
  })
})
