// DESIGN.md §7 conditions 7 (start rules), 11 (results), 14 (clean). Synthetic data only.
import { describe, expect, test } from 'claude-code/testing'

import { ACCEPT_SDK_ORIGIN, MIN_VERSION, VERIFIED_VERSIONS } from '../src/config'
import { AGENT, ME, PEER, ROOT, TARGET, world, type WorldOptions } from './fixtures/world'
import { t, tf } from '../src/i18n'
import { withCount } from './fixtures/text'

/** In the ACCEPT_SDK_ORIGIN=true copy the drawn-list checks are skipped by design: these cases hold only in the repository. */
const DRAWN_RULES = !ACCEPT_SDK_ORIGIN

const REQ = 'Please check the login handler returns 429 on repeated failure.'
const ANS = 'Done: src/auth.ts returns 429 after five failures, see line 88.'
const env = (t: string) => `<cross-session-message from="x" from-name="peer" from-mode="m">\n${t}\n</cross-session-message>`

/** One bundle: A asked B, B answered A. */
function ledger(answerCwd: string = TARGET) {
  return {
    [`msg:${ME}:10-aaaaaa`]: { kind: 'sent', at: 10, session: ME, cwd: ROOT, toName: 'answerer', text: REQ, truncated: false },
    [`msg:${PEER}:11-bbbbbb`]: { kind: 'received', at: 11, session: PEER, cwd: answerCwd, text: env(REQ).replace(/\s+/g, ' '), truncated: false },
    [`msg:${PEER}:12-cccccc`]: { kind: 'sent', at: 12, session: PEER, cwd: answerCwd, toName: 'main', text: ANS, truncated: false },
    [`msg:${ME}:13-dddddd`]: { kind: 'received', at: 13, session: ME, cwd: ROOT, text: env(ANS).replace(/\s+/g, ' '), truncated: false },
  }
}

const PANE = (surface: 'terminal' | 'desktop' | 'mobile') =>
  ({
    plugin: 'agent-debrief',
    surface,
    component: 'Pane',
    requestId: 'debrief-brief',
    props: { title: 'agent-debrief 브리핑', isFocused: false, bodyColumns: 120, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
  }) as never

const cmd = (args: string, kind = 'composer') => ({ command: 'debrief', args, origin: { kind }, presentation: {} }) as never

async function shown($: any, surface: 'terminal' | 'desktop' | 'mobile' = 'terminal', kind = 'composer') {
  await $.command.run(cmd('', kind))
  const ui = await $.ui.mount(PANE(surface))
  await ui.unmount()
}

function setup(on: any, extra: WorldOptions = {}) {
  const spawned: Record<string, unknown>[] = []
  const w = world(on, { store: ledger(), ...extra, onSpawn: e => spawned.push(e) })
  return { w, spawned }
}

describe('condition 7: starting reviews', () => {
  test('/debrief starts nothing; /debrief run after a drawn list starts one, with the target as cwd', async ($, on) => {
    const { w, spawned } = setup(on)
    await shown($)
    expect(spawned.length).toBe(0)
    const r = await $.command.run(cmd('run'))
    expect((r as { text: string }).text).toBe(tf('runResult', 1, 0))
    expect(spawned.length).toBe(1)
    // One started and none refused: the run line is drawn in the body colour.
    const brief = w.state.get('brief') as { runNote?: string; runNoteClear?: boolean }
    expect(brief.runNote).toBe(tf('runNote', 1, 0, 0))
    expect(brief.runNoteClear).toBe(true)
    // The kit hands the spawn down in the Agent tool's shape.
    expect(spawned[0]?.subagent_type ?? spawned[0]?.subagentType).toBe('agent-debrief:refuter')
    expect(spawned[0]?.cwd).toBe(TARGET)
    expect(String(spawned[0]?.prompt).includes(TARGET)).toBe(true)
  })

  test('run without a shown list starts nothing and opens the pane', async ($, on) => {
    const { spawned } = setup(on)
    const r = await $.command.run(cmd('run'))
    expect((r as { text: string }).text).toBe(t('showFirst'))
    expect(spawned.length).toBe(0)
  })

  test('a list seated only as a minimized widget is not drawn and starts nothing', async ($, on) => {
    if (!DRAWN_RULES) return
    const { spawned } = setup(on)
    await $.command.run(cmd(''))
    const p = PANE('desktop') as unknown as { props: Record<string, unknown> }
    const ui = await $.ui.mount({ ...p, props: { ...p.props, placement: 'widget' } } as never)
    await ui.unmount()
    await $.command.run(cmd('run'))
    expect(spawned.length).toBe(0)
    // Control: the refused run showed a new list; seated as a dock it is drawn and run starts.
    const dock = await $.ui.mount({ ...p, props: { ...p.props, placement: 'dock' } } as never)
    await dock.unmount()
    await $.command.run(cmd('run'))
    expect(spawned.length).toBe(1)
  })

  test('a list never drawn (pane not mounted) starts nothing', async ($, on) => {
    if (!DRAWN_RULES) return
    const { spawned } = setup(on)
    await $.command.run(cmd(''))
    await $.command.run(cmd('run'))
    expect(spawned.length).toBe(0)
  })

  test('plugin and sdk origins do nothing for run and clean', async ($, on) => {
    const { spawned } = setup(on)
    await shown($)
    for (const kind of ACCEPT_SDK_ORIGIN ? ['plugin'] : ['plugin', 'sdk']) {
      for (const a of ['run', 'run anyway', 'clean', 'clean all']) {
        expect((await $.command.run(cmd(a, kind)) as { text: string }).text).toBe(t('human'))
      }
    }
    expect(spawned.length).toBe(0)
  })

  test('a plugin-origin /debrief clears the shown list', async ($, on) => {
    const { w, spawned } = setup(on)
    await shown($)
    expect(w.state.get('shownList') !== null).toBe(true)
    await $.command.run(cmd('', 'plugin'))
    expect(w.state.get('shownList')).toBe(null)
    await shown($, 'terminal', 'plugin')
    await $.command.run(cmd('run'))
    expect(spawned.length).toBe(0)
  })

  test('isPlaced false clears the shown list', async ($, on) => {
    if (!DRAWN_RULES) return
    const { spawned } = setup(on, { placed: false })
    await shown($)
    await $.command.run(cmd('run'))
    expect(spawned.length).toBe(0)
  })

  // '2.1.4' is after '2.1.318' and '2.1.1000' before it when compared as text: numbers decide.
  for (const version of ['2.1.317', '2.1.4', '2.0.999', '1.9.400', '2.1.330-dev', '2.1', 'v2.1.330', '', '2.1.0330', '02.1.330', ' 2.1.330', '2.1.330 ']) {
    test(`a release older than ${MIN_VERSION} or not a plain release (${JSON.stringify(version)}) stops run; run anyway starts`, async ($, on) => {
      const { spawned } = setup(on, { version })
      await shown($)
      const r = await $.command.run(cmd('run'))
      expect((r as { text: string }).text).toBe(tf('version', MIN_VERSION))
      expect((r as { text: string }).text.includes('run anyway')).toBe(true)
      expect(spawned.length).toBe(0)
      await $.command.run(cmd('run anyway'))
      expect(spawned.length).toBe(1)
    })
  }

  test('the floor is a verified version', () => {
    expect(VERIFIED_VERSIONS.includes(MIN_VERSION)).toBe(true)
  })

  for (const version of ['2.1.319', '2.1.330', '2.1.1000', '2.2.0', '2.10.1', '3.0.0', '10.0.0']) {
    test(`a later release not checked (${version}) runs without anyway and says once per session that it was not checked`, async ($, on) => {
      const { w, spawned } = setup(on, { version })
      await shown($)
      const r = await $.command.run(cmd('run'))
      expect(spawned.length).toBe(1)
      expect((r as { text: string }).text).toBe(`${tf('runResult', 1, 0)}. ${tf('uncheckedVersion', version)}`)
      // A second answer to review: its run starts it without the note.
      const Q = 'Please also log each refused attempt with the user id.'
      const A = 'Done: src/auth.ts logs each refused attempt with the user id at line 95.'
      w.store.set(`msg:${ME}:20-eeeeee`, { kind: 'sent', at: 20, session: ME, cwd: ROOT, toName: 'answerer', text: Q, truncated: false })
      w.store.set(`msg:${PEER}:21-ffffff`, { kind: 'received', at: 21, session: PEER, cwd: TARGET, text: env(Q).replace(/\s+/g, ' '), truncated: false })
      w.store.set(`msg:${PEER}:22-gggggg`, { kind: 'sent', at: 22, session: PEER, cwd: TARGET, toName: 'main', text: A, truncated: false })
      w.store.set(`msg:${ME}:23-hhhhhh`, { kind: 'received', at: 23, session: ME, cwd: ROOT, text: env(A).replace(/\s+/g, ' '), truncated: false })
      await shown($)
      const r2 = await $.command.run(cmd('run'))
      expect(spawned.length).toBe(2)
      expect((r2 as { text: string }).text).toBe(tf('runResult', 1, 0))
    })
  }

  test('a later release not checked: a run that starts nothing has no note, the first that starts one has it', async ($, on) => {
    const { w, spawned } = setup(on, { version: '2.1.330', store: {} })
    await shown($)
    const r = await $.command.run(cmd('run'))
    expect(spawned.length).toBe(0)
    expect((r as { text: string }).text).toBe(tf('runResult', 0, 0))
    for (const [k, v] of Object.entries(ledger())) w.store.set(k, v)
    await shown($)
    const r2 = await $.command.run(cmd('run'))
    expect(spawned.length).toBe(1)
    expect((r2 as { text: string }).text).toBe(`${tf('runResult', 1, 0)}. ${tf('uncheckedVersion', '2.1.330')}`)
  })

  test('a version that cannot be read stops run; run anyway starts', async ($, on) => {
    const { spawned } = setup(on, { versionFails: true })
    await shown($)
    const r = await $.command.run(cmd('run'))
    expect((r as { text: string }).text).toBe(tf('version', MIN_VERSION))
    expect(spawned.length).toBe(0)
    await $.command.run(cmd('run anyway'))
    expect(spawned.length).toBe(1)
  })

  test('base decides: a development base stops even when version looks like a release; no base falls back to version', async ($, on) => {
    const { spawned } = setup(on, { version: '2.1.330', base: '2.1.330-dev' })
    await shown($)
    const r = await $.command.run(cmd('run'))
    expect((r as { text: string }).text).toBe(tf('version', MIN_VERSION))
    expect(spawned.length).toBe(0)
  })

  for (const [version, starts] of [['2.1.325', true], ['2.1.330-abc', false]] as const) {
    test(`no base: version ${version} decides (${starts ? 'runs' : 'stops'})`, async ($, on) => {
      const { spawned } = setup(on, { version, base: null })
      await shown($)
      await $.command.run(cmd('run'))
      expect(spawned.length).toBe(starts ? 1 : 0)
    })
  }

  test('the note is once per session, not once per module: after /clear (a new session id) the first run notes again', async ($, on) => {
    const S2 = '44444444-4444-4444-8444-444444444444'
    let current = ME
    const Q = 'Please also log each refused attempt with the user id.'
    const A = 'Done: src/auth.ts logs each refused attempt with the user id at line 95.'
    const second = {
      [`msg:${S2}:20-eeeeee`]: { kind: 'sent', at: 20, session: S2, cwd: ROOT, toName: 'answerer', text: Q, truncated: false },
      [`msg:${PEER}:21-ffffff`]: { kind: 'received', at: 21, session: PEER, cwd: TARGET, text: env(Q).replace(/\s+/g, ' '), truncated: false },
      [`msg:${PEER}:22-gggggg`]: { kind: 'sent', at: 22, session: PEER, cwd: TARGET, toName: 'main', text: A, truncated: false },
      [`msg:${S2}:23-hhhhhh`]: { kind: 'received', at: 23, session: S2, cwd: ROOT, text: env(A).replace(/\s+/g, ' '), truncated: false },
    }
    const { spawned } = setup(on, { version: '2.1.330', store: { ...ledger(), ...second }, sessionId: () => current })
    await shown($)
    const r = await $.command.run(cmd('run'))
    expect(spawned.length).toBe(1)
    expect((r as { text: string }).text).toBe(`${tf('runResult', 1, 0)}. ${tf('uncheckedVersion', '2.1.330')}`)
    current = S2
    await shown($)
    const r2 = await $.command.run(cmd('run'))
    expect(spawned.length).toBe(2)
    expect((r2 as { text: string }).text).toBe(`${tf('runResult', 1, 0)}. ${tf('uncheckedVersion', '2.1.330')}`)
  })

  test('run anyway on a later release not checked has no note (the person already chose to go ahead)', async ($, on) => {
    const { spawned } = setup(on, { version: '2.1.330' })
    await shown($)
    const r = await $.command.run(cmd('run anyway'))
    expect(spawned.length).toBe(1)
    expect((r as { text: string }).text).toBe(tf('runResult', 1, 0))
  })

  for (const version of VERIFIED_VERSIONS) {
    test(`verified engine version ${version} runs without anyway`, async ($, on) => {
      const { spawned } = setup(on, { version })
      await shown($)
      await $.command.run(cmd('run'))
      expect(spawned.length).toBe(1)
    })
  }

  test('a list older than 10 minutes starts nothing', async ($, on) => {
    const { w, spawned } = setup(on)
    await shown($)
    await w.clock.advance(10 * 60_000 + 1)
    await $.command.run(cmd('run'))
    expect(spawned.length).toBe(0)
  })

  test('an answer changed after the list was shown is refused', async ($, on) => {
    const { w, spawned } = setup(on)
    await shown($)
    const k = `msg:${PEER}:12-cccccc`
    w.store.set(k, { ...(w.store.get(k) as object), text: ANS + ' And all tests pass.' })
    const r = await $.command.run(cmd('run'))
    expect((r as { text: string }).text).toBe(tf('runResult', 0, 1))
    expect(spawned.length).toBe(0)
  })

  test('a bridge run needs the list drawn on a non-terminal surface', async ($, on) => {
    if (!DRAWN_RULES) return
    const { spawned } = setup(on)
    await shown($, 'terminal', 'bridge')
    await $.command.run(cmd('run', 'bridge'))
    expect(spawned.length).toBe(0)
    await shown($, 'mobile', 'bridge')
    await $.command.run(cmd('run', 'bridge'))
    expect(spawned.length).toBe(1)
  })

  test('the asking root overlapping the target, and a home-like target, are refused', async ($, on) => {
    const { spawned } = setup(on, { store: ledger(`${ROOT}/sub`) })
    await shown($)
    await $.command.run(cmd('run'))
    expect(spawned.length).toBe(0)
  })

  test('a target with .ssh right below it is refused', async ($, on) => {
    const { spawned } = setup(on, { missing: p => !p.split('\\').join('/').endsWith('/.ssh') })
    await shown($)
    await $.command.run(cmd('run'))
    expect(spawned.length).toBe(0)
  })

  test('network spellings in the ledger cwd are never stat-ed', async ($, on) => {
    const { w, spawned } = setup(on, { store: ledger('\\\\host\\share\\x') })
    await shown($)
    expect(w.stats.some(p => p.includes('host'))).toBe(false)
    expect(spawned.length).toBe(0)
  })

  test('rev: written five times refused: no spawn', async ($, on) => {
    let block = false
    const { w, spawned } = setup(on, { refuseSet: k => block && k.startsWith('rev:') })
    await shown($)
    block = true
    const running = $.command.run(cmd('run'))
    for (let i = 0; i < 20; i++) await w.clock.advance(100)
    await running
    expect(spawned.length).toBe(0)
  })
})

describe('condition 11: results', () => {
  test('the refuter turn.complete stores verdicts, notifies counts, and a second one changes nothing', async ($, on) => {
    let rid = ''
    const { w } = setup(on, { agents: () => [{ id: AGENT, type: 'agent-debrief:refuter', description: `agent-debrief review ${rid}`, status: 'running', spawnedBy: 'agent-debrief' } as never] })
    on('turn.complete', (_: unknown, e: { answer: string }) => ({ text: e.answer }))
    on('tool.call', () => ({ result: {} as never }))
    await shown($)
    await $.command.run(cmd('run'))
    rid = Object.keys((w.state.get('reviews') ?? {}) as object)[0] ?? ''
    await $.tool.call({ tool: 'Read', file_path: `${TARGET}/src/auth.ts`, agentId: AGENT } as never)
    const block = JSON.stringify({ claims: [{ n: 1, claim: 'src/auth.ts returns 429 after five failures', verdict: 'confirmed', evidence: `${TARGET}/src/auth.ts:88`, reason: 'line 88' }] })
    await $.turn.complete({ agentId: AGENT, answer: block, reason: 'answer', durationMs: 1, isAborted: false, turnId: 't' } as never)
    await w.clock.settle()
    const rev = [...w.store.entries()].find(([k]) => k.startsWith('rev:'))?.[1] as { status: string; verdicts: { evidence: string; verdict: string }[] }
    expect(rev.status).toBe('done')
    expect(rev.verdicts[0]?.evidence).toBe('src/auth.ts:88')
    expect(w.notes.some(n => n.includes('✅1'))).toBe(true)
    await $.turn.complete({ agentId: AGENT, answer: '{"claims":[]}', reason: 'answer', durationMs: 1, isAborted: false, turnId: 't2' } as never)
    await w.clock.settle()
    const again = [...w.store.entries()].find(([k]) => k.startsWith('rev:'))?.[1] as { verdicts: unknown[] }
    expect(again.verdicts.length).toBe(1)
  })

  test('an aborted refuter turn fails the review', async ($, on) => {
    let rid = ''
    const { w } = setup(on, { agents: () => [{ id: AGENT, type: 'agent-debrief:refuter', description: `agent-debrief review ${rid}`, status: 'running', spawnedBy: 'agent-debrief' } as never] })
    on('turn.complete', (_: unknown, e: { answer: string }) => ({ text: e.answer }))
    await shown($)
    await $.command.run(cmd('run'))
    rid = Object.keys((w.state.get('reviews') ?? {}) as object)[0] ?? ''
    await $.turn.complete({ agentId: AGENT, answer: '', reason: 'aborted', durationMs: 1, isAborted: true, turnId: 't' } as never)
    await w.clock.settle()
    const rev = [...w.store.entries()].find(([k]) => k.startsWith('rev:'))?.[1] as { status: string }
    expect(rev.status).toBe('failed')
  })

  test('a spawn that is denied fails the review', async ($, on) => {
    const { w } = setup(on, { spawnId: null })
    await shown($)
    const r = await $.command.run(cmd('run'))
    await w.clock.settle()
    expect((r as { text: string }).text).toBe(tf('runResult', 0, 1))
  })
})

describe('condition 14: clean', () => {
  test('clean keeps ref:, clean all removes every key', async ($, on) => {
    const { w } = setup(on, { store: { ...ledger(), [`ref:${AGENT}`]: { at: 1, session: ME } } })
    await $.command.run(cmd('clean'))
    expect(w.store.has(`ref:${AGENT}`)).toBe(true)
    expect(w.store.has(`msg:${ME}:10-aaaaaa`)).toBe(false)
    expect(w.store.has(`msg:${PEER}:12-cccccc`)).toBe(true)
    const r = await $.command.run(cmd('clean all'))
    expect(withCount(tf('cleanedAll', 987654)).test((r as { text: string }).text)).toBe(true)
    expect(w.store.size).toBe(0)
  })
})
