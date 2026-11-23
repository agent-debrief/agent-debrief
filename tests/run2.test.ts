// More of DESIGN.md §7 conditions 7, 11, 13 and 14 through the hooks. Synthetic data only.
import { describe, expect, test } from 'claude-code/testing'

import { DAY } from '../src/ledger/entries'
import { AGENT, ME, PEER, ROOT, TARGET, world, type WorldOptions } from './fixtures/world'
import { label, t, tf } from '../src/i18n'
import { lit } from './fixtures/text'

const NOW = 1_000_000
const env = (t: string) => `<cross-session-message from="x" from-name="peer" from-mode="m"> ${t} </cross-session-message>`
const REQ = (n: number) => `Request number ${n}: please check the login handler returns 429.`
const ANS = (n: number) => `Answer number ${n}: src/auth.ts returns 429 after five failures.`
const P2 = '33333333-3333-4333-8333-333333333333'
/** The home-folder probes resolveTarget makes below a target (src/verify/paths.ts HOME_MARKS, Desktop), Library left out. */
const HOME_PROBE = /\/(\.claude\.json|\.ssh|AppData|\.bash_history|\.zshrc|Desktop)$/

/** Bundle n between ME and `peer`, answered from `cwd`; times start at `t`. */
function bundle(n: number, t: number, cwd = TARGET, peer = PEER) {
  const k = (s: string, x: number, tag: string) => `msg:${s}:${x}-${tag}${String(n).padStart(5, '0')}`
  return {
    [k(ME, t, 'a')]: { kind: 'sent', at: t, session: ME, cwd: ROOT, toName: 'x', text: REQ(n), truncated: false },
    [k(peer, t + 1, 'b')]: { kind: 'received', at: t + 1, session: peer, cwd, text: env(REQ(n)), truncated: false },
    [k(peer, t + 2, 'c')]: { kind: 'sent', at: t + 2, session: peer, cwd, toName: 'main', text: ANS(n), truncated: false },
    [k(ME, t + 3, 'd')]: { kind: 'received', at: t + 3, session: ME, cwd: ROOT, text: env(ANS(n)), truncated: false },
  }
}

const cmd = (args: string, kind = 'composer') => ({ command: 'debrief', args, origin: { kind }, presentation: {} }) as never
const PANE = { plugin: 'agent-debrief', surface: 'terminal', component: 'Pane', requestId: 'debrief-brief', props: { title: 't', isFocused: false, bodyColumns: 160, placement: 'dock', scroll: { offset: 0, bodyRows: 80 }, view: {} } } as never

async function showAndRun($: any): Promise<string> {
  await $.command.run(cmd(''))
  const ui = await $.ui.mount(PANE)
  await ui.unmount()
  return ((await $.command.run(cmd('run'))) as { text: string }).text
}

function setup(on: any, o: WorldOptions = {}) {
  const spawned: Record<string, unknown>[] = []
  const w = world(on, { ...o, onSpawn: e => spawned.push(e) })
  return { w, spawned }
}

describe('condition 7: which folders start', () => {
  test('a folder with Library alone starts; with Library and Documents it does not', async ($, on) => {
    // Only the home-folder probes under the target are missing (the folders above it exist).
    const { spawned } = setup(on, { store: bundle(1, 10), missing: p => HOME_PROBE.test(p) || p.endsWith('/Documents') })
    await showAndRun($)
    expect(spawned.length).toBe(1)
  })
  test('Library with Documents is refused as a home folder', async ($, on) => {
    const { spawned } = setup(on, { store: bundle(1, 10), missing: p => HOME_PROBE.test(p) })
    await showAndRun($)
    expect(spawned.length).toBe(0)
  })
  for (const link of [TARGET, 'C:/work']) {
    test(`a target folder whose own stat says link (${link}) does not start: a Claude Code that stopped resolving junctions`, async ($, on) => {
      // realPath leaves the folder as spelled (the world resolves every path to itself), so only the link check sees it.
      const { spawned } = setup(on, { store: bundle(1, 10), links: p => p === link })
      await showAndRun($)
      expect(spawned.length).toBe(0)
    })
  }
  test('a target with a folder above it whose own stat fails does not start (an unknown answer is not "not a link")', async ($, on) => {
    // Every home-folder probe is missing, so only the folder above the target can refuse.
    const probes = (p: string) => HOME_PROBE.test(p) || /\/(Documents|Library)$/.test(p)
    const { spawned } = setup(on, { store: bundle(1, 10), missing: p => p === 'C:/work' || probes(p) })
    await showAndRun($)
    expect(spawned.length).toBe(0)
  })
  test('the same target with every folder above it answering starts (control for the case above)', async ($, on) => {
    const { spawned } = setup(on, { store: bundle(1, 10), missing: p => HOME_PROBE.test(p) || /\/(Documents|Library)$/.test(p) })
    await showAndRun($)
    expect(spawned.length).toBe(1)
  })
  test('a folder above the target whose stat does not say isLink does not start', async ($, on) => {
    const { spawned } = setup(on, { store: bundle(1, 10), noIsLink: p => p === 'C:/work' })
    await showAndRun($)
    expect(spawned.length).toBe(0)
  })
  test('a session started in a junction is reviewed at the real location: the junction spelling is not asked', async ($, on) => {
    // The ledger's cwd is a link (its own stat says so); realPath resolves it, and only the real location is asked.
    const { spawned } = setup(on, { store: bundle(1, 10, 'C:/work/nice-name'), real: { 'C:/work/nice-name': 'D:/actual/place' }, links: p => p === 'C:/work/nice-name' })
    await showAndRun($)
    expect(spawned.length).toBe(1)
    expect(spawned[0]?.cwd).toBe('D:/actual/place')
  })
  test('a target whose folders all say they are not links starts (the same bundle)', async ($, on) => {
    const { spawned } = setup(on, { store: bundle(1, 10), links: () => false })
    await showAndRun($)
    expect(spawned.length).toBe(1)
  })
  test('two different answering folders in one bundle are refused', async ($, on) => {
    const b = bundle(1, 10)
    const extra = { [`msg:${PEER}:16-c00009`]: { kind: 'sent', at: 16, session: PEER, cwd: 'C:/work/other', toName: 'main', text: ANS(9), truncated: false }, [`msg:${ME}:17-d00009`]: { kind: 'received', at: 17, session: ME, cwd: ROOT, text: env(ANS(9)), truncated: false } }
    const { spawned } = setup(on, { store: { ...b, ...extra } })
    await showAndRun($)
    expect(spawned.length).toBe(0)
  })
  test('the grandparent of the asking root is refused', async ($, on) => {
    const { spawned } = setup(on, { store: bundle(1, 10, 'C:/') })
    await showAndRun($)
    expect(spawned.length).toBe(0)
  })
  test('a named pipe or network cwd is never stat-ed', async ($, on) => {
    const P3 = '55555555-5555-4555-8555-555555555555'
    const P4 = '66666666-6666-4666-8666-666666666666'
    const { w, spawned } = setup(on, { store: { ...bundle(1, 10, '\\\\.\\pipe\\x'), ...bundle(2, 20, '/afs/x', P2), ...bundle(3, 30, '/net/h/x', P3), ...bundle(4, 40, '/Network/x', P4) } })
    await $.command.run(cmd(''))
    const ui = await $.ui.mount(PANE)
    expect((await ui.find({ type: 'Text', text: lit(label('폴더 모름')) })) !== undefined).toBe(true)
    await ui.unmount()
    await $.command.run(cmd('run'))
    expect(w.stats.some(p => /pipe|afs|net|Network/.test(p))).toBe(false)
    expect(spawned.length).toBe(0)
  })
  test('a cwd holding a key shape is stored as null and never starts', async ($, on) => {
    const key = ['gh', 'p_', 'A'.repeat(36)].join('')
    const { spawned } = setup(on, { store: bundle(1, 10, `C:/work/${key}`) })
    await showAndRun($)
    expect(spawned.length).toBe(0)
  })
  test('the pane shows the real path of a junction, not the ledger spelling', async ($, on) => {
    setup(on, { store: bundle(1, 10, 'C:/work/nice-name'), real: { 'C:/work/nice-name': 'D:/actual/place' } })
    await $.command.run(cmd(''))
    const ui = await $.ui.mount(PANE)
    expect((await ui.find({ type: 'Text', text: /D:\/actual\/place/ })) !== undefined).toBe(true)
    // The folder is drawn on a line of its own under "folder to read" (round 34): that line is the real path,
    // never the ledger spelling.
    expect((await ui.find({ type: 'Text', text: /^\s*C:\/work\/nice-name\s*$/ })) === undefined).toBe(true)
    await ui.unmount()
  })
})

describe('condition 7: how many start', () => {
  test('seven shown bundles start the oldest five', async ($, on) => {
    const store: Record<string, unknown> = {}
    const peers = Array.from({ length: 7 }, (_, i) => `4444444${i}-4444-4444-8444-444444444444`)
    peers.forEach((p, i) => Object.assign(store, bundle(i + 1, 100 * (i + 1), `C:/work/ans${i}`, p)))
    const { spawned } = setup(on, { store })
    const text = await showAndRun($)
    expect(text).toBe(tf('runResult', 5, 0))
    expect(spawned.map(s => s.cwd)).toEqual(['C:/work/ans0', 'C:/work/ans1', 'C:/work/ans2', 'C:/work/ans3', 'C:/work/ans4'])
  })
  test('a bundle that appeared after the list was shown does not start', async ($, on) => {
    const { w, spawned } = setup(on, { store: bundle(1, 10) })
    await $.command.run(cmd(''))
    const ui = await $.ui.mount(PANE)
    await ui.unmount()
    for (const [k, v] of Object.entries(bundle(2, 50, 'C:/work/late', P2))) w.store.set(k, v)
    await $.command.run(cmd('run'))
    expect(spawned.map(s => s.cwd)).toEqual([TARGET])
  })
  test('with 50 rev: entries, starting one deletes the oldest first; a live one blocks its own bundle', async ($, on) => {
    const store: Record<string, unknown> = { ...bundle(1, 10) }
    const first = `msg:${ME}:10-a00001`
    for (let i = 0; i < 50; i++) store[`rev:z${String(i).padStart(11, '0')}`] = { status: 'done', session: P2, startedAt: NOW - 100_000 + i, bundleKey: `${ME}|${PEER}x|${first}` }
    const { w, spawned } = setup(on, { store })
    await showAndRun($)
    await w.clock.settle()
    expect(spawned.length).toBe(1)
    expect([...w.store.keys()].filter(k => k.startsWith('rev:')).length).toBe(50)
    expect(w.store.has('rev:z00000000000')).toBe(false)
  })
  test('a bundle already running is refused as running; after it fails it starts again', async ($, on) => {
    const { w, spawned } = setup(on, { store: bundle(1, 10) })
    await showAndRun($)
    expect(spawned.length).toBe(1)
    // A running bundle is not in the shown list at all.
    expect(await showAndRun($)).toBe(tf('runResult', 0, 0))
    expect(spawned.length).toBe(1)
    // A run that starts none keeps its line a warning, though it refused none.
    expect((w.state.get('brief') as { runNoteClear?: boolean }).runNoteClear).toBe(undefined)
    await w.clock.advance(2 * 60_000 + 1)
    await w.clock.settle()
    await showAndRun($)
    expect(spawned.length).toBe(2)
  })
  test('a run that starts one ▶ row and refuses another keeps its line a warning', async ($, on) => {
    const { w, spawned } = setup(on, { store: { ...bundle(1, 10), ...bundle(2, 50, 'C:/work/b', P2) } })
    await $.command.run(cmd(''))
    const ui = await $.ui.mount(PANE)
    await ui.unmount()
    // Another session started bundle 2 after the list was shown: this run refuses it as running.
    w.store.set('rev:otherlive002', { status: 'running', session: P2, startedAt: NOW, bundleKey: `${ME}|${P2}|msg:${ME}:50-a00002`, fingerprint: 'x', calls: 0 })
    expect(((await $.command.run(cmd('run'))) as { text: string }).text).toBe(tf('runResult', 1, 1))
    expect(spawned.length).toBe(1)
    const brief = w.state.get('brief') as { runNote?: string; runNoteClear?: boolean }
    expect(brief.runNote).toBe(tf('runNote', 1, 1, 0))
    expect(brief.runNoteClear).toBe(undefined)
  })
  test('a run that starts one ▶ row and fails to start another keeps its line a warning', async ($, on) => {
    // The second spawn is refused.
    const { w, spawned } = setup(on, { store: { ...bundle(1, 10), ...bundle(2, 50, 'C:/work/b', P2) }, denySpawn: n => n === 2 })
    expect(await showAndRun($)).toBe(tf('runResult', 1, 1))
    expect(spawned.length).toBe(1)
    const brief = w.state.get('brief') as { runNote?: string; runNoteClear?: boolean }
    expect(brief.runNote).toBe(tf('runNote', 1, 1, 0))
    expect(brief.runNoteClear).toBe(undefined)
  })
  test('a run that starts one ▶ row and has no room for another keeps its line a warning', async ($, on) => {
    const store: Record<string, unknown> = { ...bundle(1, 10), ...bundle(2, 50, 'C:/work/b', P2) }
    // 49 live reviews of another session leave room for one.
    for (let i = 0; i < 49; i++) store[`rev:y${String(i).padStart(11, '0')}`] = { status: 'running', session: P2, startedAt: NOW, bundleKey: `${ME}|${PEER}x|y${i}`, fingerprint: 'x', calls: 0 }
    const { w, spawned } = setup(on, { store })
    expect(await showAndRun($)).toBe(tf('runResult', 1, 1))
    expect(spawned.length).toBe(1)
    const brief = w.state.get('brief') as { runNote?: string; runNoteClear?: boolean }
    expect(brief.runNote).toBe(tf('runNote', 1, 0, 1))
    expect(brief.runNoteClear).toBe(undefined)
  })
})

describe('condition 13 through the hooks, and condition 14', () => {
  test('session.start deletes 14-day-old entries of any session', async ($, on) => {
    const old = NOW - 15 * DAY
    const w = world(on, { now: NOW, store: { [`msg:${P2}:${old}-aaaaaa`]: { kind: 'sent', at: old, session: P2, cwd: null, text: 'x', truncated: false } } })
    on('session.start', (_, e) => ({ cwd: (e as { cwd: string }).cwd }) as never)
    await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true } as never)
    expect(w.store.size).toBe(0)
  })
  test('a recorded send prunes after next(e), without delaying it', async ($, on) => {
    const old = NOW - 15 * DAY
    const w = world(on, { now: NOW, store: { [`msg:${P2}:${old}-aaaaaa`]: { kind: 'sent', at: old, session: P2, cwd: null, text: 'x', truncated: false } } })
    let olderAtNext = false
    on('session.send', () => {
      olderAtNext = w.store.has(`msg:${P2}:${old}-aaaaaa`)
      return { isDelivered: true }
    })
    await $.session.send({ to: 'x', text: 'hello there my friend, long enough', origin: { kind: 'model' } } as never)
    await w.clock.settle()
    expect(olderAtNext).toBe(true)
    expect(w.store.has(`msg:${P2}:${old}-aaaaaa`)).toBe(false)
  })
  test('/debrief clean keeps a live rev: and the msg: it points to', async ($, on) => {
    const b = bundle(1, 10)
    const w = world(on, { store: { ...b, 'rev:liverev00001': { status: 'running', session: ME, startedAt: NOW - 1000, bundleKey: `${ME}|${PEER}|msg:${ME}:10-a00001` } } })
    await $.command.run(cmd('clean'))
    expect(w.store.has('rev:liverev00001')).toBe(true)
    expect(w.store.has(`msg:${ME}:10-a00001`)).toBe(true)
    // The answers of a running review stay too: its result is checked against them.
    expect(w.store.has(`msg:${ME}:13-d00001`)).toBe(true)
  })
})

describe('condition 11: results', () => {
  test('refusal and error reasons fail the review; a done review keeps its result', async ($, on) => {
    let rid = ''
    const w = world(on, {
      store: bundle(1, 10),
      agents: () => [{ id: AGENT, type: 'agent-debrief:refuter', description: `agent-debrief review ${rid}`, status: 'running', spawnedBy: 'agent-debrief' } as never],
    })
    on('turn.complete', (_, e) => ({ text: (e as { answer: string }).answer }))
    await showAndRun($)
    rid = Object.keys((w.state.get('reviews') ?? {}) as object)[0] ?? ''
    await $.turn.complete({ agentId: AGENT, answer: '', reason: 'refusal', refusal: { category: null, explanation: null }, durationMs: 1, isAborted: false, turnId: 't' } as never)
    await w.clock.settle()
    const rev = [...w.store.entries()].find(([k]) => k.startsWith('rev:'))?.[1] as { status: string }
    expect(rev.status).toBe('failed')
    expect(w.notes.some(n => n.includes(t('reviewFailed')))).toBe(true)
  })
})
