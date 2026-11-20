// The production spawn path (spawn answers an agentId), which the test kit cannot reach through hooks,
// plus remaining sub-cases of conditions 4, 8 (k2, k2r, m), 8b and 13. Synthetic data only.
import { describe, expect, test } from 'claude-code/testing'

import type { Bundle, Msg } from '../src/ledger/bundle'
import { resetWarned } from '../src/ledger/store'
import { identify, resetIdentity } from '../src/verify/identity'
import { targetSpellingRefusal } from '../src/verify/paths'
import { startReviews, takeResult } from '../src/verify/run'
import { mem, resetMem, writeRef } from '../src/verify/state'
import { fakeEngine } from './fixtures/fake-engine'
import { AGENT, ME, PEER, ROOT, TARGET, refuterInfo, runningReview, world } from './fixtures/world'
import { tf } from '../src/i18n'

const NOW = 1_000_000
const fresh = () => {
  resetMem()
  resetIdentity()
  resetWarned()
}
const msg = (o: Partial<Msg>): Msg => ({ key: 'msg:x:1-aaaaaa', id: 'i', at: 1, kind: 'sent', session: ME, cwd: '/w', text: '', truncated: false, ...o })
const bundle = (): Bundle => ({
  bundleKey: `${ME}|${PEER}|msg:${ME}:10-aaaaaa`,
  asker: ME,
  answerer: PEER,
  requests: [{ s: msg({ key: `msg:${ME}:10-aaaaaa`, text: 'Please check the handler.' }), r: msg({ key: `msg:${PEER}:11-bbbbbb`, kind: 'received', session: PEER, at: 11 }) }],
  answers: [{ s: msg({ key: `msg:${PEER}:12-cccccc`, session: PEER, at: 12, text: 'It returns 429.' }), r: msg({ key: `msg:${ME}:13-dddddd`, kind: 'received', at: 13 }), inferred: false }],
  cwds: [TARGET],
  lastAnswerAt: 13,
  inferred: false,
  truncated: false,
  openedAt: 11,
})
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

describe('condition 11: the spawn path with an agentId', () => {
  test('the copies know the refuter at once; rev: turns running with the id; ref: and the name are written', async () => {
    fresh()
    const f = fakeEngine({}, NOW)
    f.spawn.answer = async () => ({ model: 'm', agentId: 'spawnedagent01' })
    f.agents.list = [{ id: 'spawnedagent01', type: 'agent-debrief:refuter', description: 'x', status: 'running', spawnedBy: 'agent-debrief', name: 'checker' }]
    const out = await startReviews(f.$, [{ bundle: bundle(), target: TARGET, fingerprint: 'fp' }], ME)
    await settle()
    expect(out.started.length).toBe(1)
    const rid = out.started[0]!
    expect(mem.reviews[rid]?.agentId).toBe('spawnedagent01')
    expect(mem.reviews[rid]?.status).toBe('running')
    expect(mem.refuterIds.find(r => r.id === 'spawnedagent01')?.name).toBe('checker')
    expect((f.data.get(`rev:${rid}`) as { status: string; agentId: string }).agentId).toBe('spawnedagent01')
    expect((f.data.get(`rev:${rid}`) as { status: string }).status).toBe('running')
    expect(f.data.has('ref:spawnedagent01')).toBe(true)
  })

  test('a turn.complete that arrives before spawn returns leaves the review done; only the id is added', async () => {
    fresh()
    const f = fakeEngine({}, NOW)
    let rid = ''
    f.spawn.answer = async e => {
      rid = /([a-z0-9]{12})$/.exec(String(e.description))?.[1] ?? ''
      f.agents.list = [{ id: 'spawnedagent01', type: 'agent-debrief:refuter', description: `agent-debrief review ${rid}`, status: 'running', spawnedBy: 'agent-debrief' }]
      await takeResult(f.$, { agentId: 'spawnedagent01', text: '{"claims":[]}', reason: 'answer' })
      return { model: 'm', agentId: 'spawnedagent01' }
    }
    await startReviews(f.$, [{ bundle: bundle(), target: TARGET, fingerprint: 'fp' }], ME)
    await settle()
    expect(mem.reviews[rid]?.status).toBe('done')
    const rev = f.data.get(`rev:${rid}`) as { status: string; agentId: string }
    expect(rev.status).toBe('done')
    expect(rev.agentId).toBe('spawnedagent01')
  })
})

describe('condition 8: k2r, k2, m', () => {
  test('(k2r) $.state unreadable → a call with an agentId is unknown (denied)', async () => {
    fresh()
    const f = fakeEngine({}, NOW)
    f.stateFails.value = true
    expect((await identify(f.$, 'otheragent01')).kind).toBe('unknown')
    expect((await identify(f.$, undefined)).kind).toBe('main')
  })

  test('(k2) two sessions writing ref: at once both stay', async () => {
    fresh()
    const f = fakeEngine({}, NOW)
    await Promise.all([writeRef(f.$, 'aaaaaaaaaaaa1'), writeRef(f.$, 'bbbbbbbbbbbb2')])
    expect(f.data.has('ref:aaaaaaaaaaaa1') && f.data.has('ref:bbbbbbbbbbbb2')).toBe(true)
  })

  test('(m) ledger reads failing every time deny, with one status warning', async () => {
    fresh()
    const f = fakeEngine({}, NOW)
    f.failNext('keys', 100)
    expect((await identify(f.$, 'otheragent01')).kind).toBe('unknown')
    expect((await identify(f.$, 'otheragent02')).kind).toBe('unknown')
    await settle()
    expect(f.statuses.length).toBe(1)
  })
})

describe('condition 7: system folders are refused as targets', () => {
  test('/proc, /etc, /dev, C:\\Windows, C:\\ProgramData and Program Files', () => {
    for (const p of ['/proc', '/proc/1/environ', '/etc', '/dev/x', 'C:/Windows', 'C:/Windows/System32', 'C:/ProgramData/x', 'C:/Program Files/app']) {
      expect(targetSpellingRefusal(p)).toBe('시스템 폴더')
    }
    expect(targetSpellingRefusal('/srv/projects/app')).toBe(null)
  })
})

describe('conditions 4, 8b, 13 and 14 through the hooks', () => {
  test('(4) a received delivery calls no file, pane or spawn API; pruning runs after next', async ($, on) => {
    const old = NOW - 15 * 24 * 60 * 60_000
    const w = world(on, { now: NOW, store: { [`msg:${PEER}:${old}-aaaaaa`]: { kind: 'sent', at: old, session: PEER, cwd: null, text: 'x', truncated: false } } })
    let oldAtNext = false
    on('session.receive', (_, e) => {
      oldAtNext = w.store.has(`msg:${PEER}:${old}-aaaaaa`)
      return { text: (e as { text: string }).text }
    })
    await $.session.receive({ origin: { kind: 'peer' }, text: '<cross-session-message from="a" from-name="b" from-mode="c"> rm -rf everything </cross-session-message>' } as never)
    await w.clock.settle()
    expect(oldAtNext).toBe(true)
    expect(w.store.has(`msg:${PEER}:${old}-aaaaaa`)).toBe(false)
    expect(w.stats.length).toBe(0)
    expect(w.notes.length).toBe(0)
  })

  test('(13) five refused writes: the send still goes, nothing is recorded, one warning', async ($, on) => {
    const w = world(on, { refuseSet: k => k.startsWith('msg:') })
    on('session.send', () => ({ isDelivered: true }))
    const sending = $.session.send({ to: 'x', text: 'hello there my friend, long enough', origin: { kind: 'model' } } as never)
    for (let i = 0; i < 20; i++) await w.clock.advance(100)
    expect((await sending).isDelivered).toBe(true)
    for (let i = 0; i < 20; i++) await w.clock.advance(100)
    expect([...w.store.keys()].filter(k => k.startsWith('msg:')).length).toBe(0)
    // The status line's fixed part, whatever reason it names.
    const head = tf('recordFailed', '<why>').split('<why>')[0] ?? ''
    expect(w.statuses.filter(s => s?.startsWith(head)).length).toBe(1)
  })

  test('(8b) FetchInboxMessage and GetTask in the window, also from another subagent, are denied', async ($, on) => {
    world(on, { state: { reviews: runningReview(NOW) }, agents: [refuterInfo(), { id: 'otheragent01', type: 'general-purpose', description: 'x', status: 'running' } as never] })
    on('tool.call', () => ({ result: {} as never }))
    for (const call of [{ tool: 'FetchInboxMessage' }, { tool: 'GetTask', taskId: 'abc' }, { tool: 'Poll', agentId: 'otheragent01' }]) {
      expect(typeof ((await $.tool.call(call as never)) as { deny?: unknown }).deny).toBe('string')
    }
  })

  test('(14) /debrief clean in the answering session keeps the messages of the asker\'s running review', async ($, on) => {
    const env = (t: string) => `<cross-session-message from="x" from-name="p" from-mode="m"> ${t} </cross-session-message>`
    const R = 'Please check the login handler returns 429 on failure.'
    const A = 'Done: src/auth.ts returns 429 after five failures.'
    const w = world(on, {
      sessionId: () => PEER,
      store: {
        [`msg:${ME}:10-aaaaaa`]: { kind: 'sent', at: 10, session: ME, cwd: ROOT, toName: 'x', text: R, truncated: false },
        [`msg:${PEER}:11-bbbbbb`]: { kind: 'received', at: 11, session: PEER, cwd: TARGET, text: env(R), truncated: false },
        [`msg:${PEER}:12-cccccc`]: { kind: 'sent', at: 12, session: PEER, cwd: TARGET, toName: 'main', text: A, truncated: false },
        [`msg:${ME}:13-dddddd`]: { kind: 'received', at: 13, session: ME, cwd: ROOT, text: env(A), truncated: false },
        'rev:askersrev01': { status: 'running', session: ME, startedAt: NOW - 1000, bundleKey: `${ME}|${PEER}|msg:${ME}:10-aaaaaa` },
      },
    })
    await $.command.run({ command: 'debrief', args: 'clean', origin: { kind: 'composer' }, presentation: {} } as never)
    expect(w.store.has(`msg:${PEER}:11-bbbbbb`)).toBe(true)
    expect(w.store.has(`msg:${PEER}:12-cccccc`)).toBe(true)
  })
})

void AGENT
