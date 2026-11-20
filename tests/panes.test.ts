// DESIGN.md §④ brief and §⑤ map as drawn: times, session tags, groups, one card per result, tones, the empty
// state, and the count-only notification when answers arrive. Synthetic data only.
import { describe, expect, test } from 'claude-code/testing'

import type { BriefView, MapView } from '../types'
import { resetReady } from '../src/brief/command'
import { briefBlocks, briefLines, mapBlocks, mapLines, when } from '../src/brief/render'
import { setLang, t, tf } from '../src/i18n'
import { ME, PEER, ROOT, TARGET, world } from './fixtures/world'

/** Local times, so the test reads the same in every time zone. */
const at = (day: number, h: number, m: number) => new Date(2026, 10, day, h, m).getTime()
const NOW = at(20, 14, 32)

const brief = (over: Partial<BriefView> = {}): BriefView => ({
  at: NOW,
  done: 1,
  running: 1,
  remaining: 2,
  refused: 1,
  rows: [
    {
      peer: 'api-server',
      status: '검토 끝',
      partial: false,
      overflow: false,
      confirmed: [{ session: 'api-server', claim: 'returns 429 after a failed login', evidence: 'src/auth.ts:88', reason: '' }],
      needsCheck: [{ session: 'api-server', claim: 'all tests pass', evidence: '근거 없음', reason: 'a read-only tool cannot see test results' }],
      dismissed: [],
      askedAt: at(20, 13, 0),
      answeredAt: at(20, 13, 30),
      reviewedAt: at(20, 13, 40),
      sessionTag: 'aaaaaa',
    },
  ],
  candidates: [
    { bundleKey: 'k2', peer: 'docs', target: 'C:/w/docs', willRun: false, askedAt: at(19, 9, 0), answeredAt: at(19, 11, 5), sessionTag: 'cccccc' },
    { bundleKey: 'k1', peer: 'api-server', target: 'C:/w/api', willRun: true, askedAt: at(20, 14, 5), answeredAt: at(20, 14, 21), sessionTag: 'bbbbbb' },
    { bundleKey: 'k3', peer: 'home', target: '', refusal: '홈 폴더', willRun: false, sessionTag: 'dddddd' },
    { bundleKey: 'k4', peer: 'svc', target: 'C:/w/svc', note: '검토 중', running: true, willRun: false, startedAt: at(20, 14, 30), sessionTag: 'eeeeee' },
  ],
  listId: 'list01',
  ...over,
})

/** Index of the first line holding `s`; fails the test when there is none, so an order check cannot pass on a missing line. */
const indexOf = (lines: string[], s: string) => {
  const i = lines.findIndex(l => l.includes(s))
  expect(i >= 0).toBe(true)
  return i
}

describe('panes: the brief', () => {
  test('times: hh:mm today, MM/DD on another day, the gap from asking to answering; session tags tell sessions apart', () => {
    setLang('en')
    const out = briefLines(brief()).lines.join('\n')
    expect(out.includes(' ▶ api-server #bbbbbb')).toBe(true)
    expect(out.includes('asked 14:05 · answered 14:21 (16 min later)')).toBe(true)
    expect(out.includes('asked 11/19 09:00 · answered 11/19 11:05 (2 h 5 min later)')).toBe(true)
    expect(out.includes('folder to read: C:/w/api')).toBe(true)
    expect(out.includes('agent-debrief · brief · updated 14:32')).toBe(true)
  })

  test('one count: the head says what the sections show (to review = rows that can start, won\'t start apart)', () => {
    setLang('en')
    const lines = briefLines(brief()).lines
    expect(lines[1]).toBe("Reviewed 1 · reviewing 1 · to review 2 · won't start 1")
    indexOf(lines, 'To review (2)')
    indexOf(lines, "Won't start (1)")
    expect(briefLines(brief({ refused: 0 })).lines[1]).toBe('Reviewed 1 · reviewing 1 · to review 2')
  })

  test('groups: ▶ rows first under "To review", refusals under "Won\'t start", running reviews with their start time', () => {
    setLang('en')
    const lines = briefLines(brief()).lines
    expect(indexOf(lines, 'To review (2)') < indexOf(lines, ' ▶ api-server')).toBe(true)
    expect(indexOf(lines, ' ▶ api-server') < indexOf(lines, ' · docs')).toBe(true)
    expect(indexOf(lines, ' · docs') < indexOf(lines, "Won't start (1)")).toBe(true)
    indexOf(lines, ' ✗ home #dddddd — home folder')
    expect(indexOf(lines, 'Reviewing (1)') < indexOf(lines, ' … svc #eeeeee')).toBe(true)
    indexOf(lines, 'started 14:30')
  })

  test('a running review stays under "Reviewing" when a later run notes it ("last run: reviewing")', () => {
    setLang('en')
    const c = brief().candidates.map(x => (x.running ? { ...x, note: '지난 run: 검토 중' } : x))
    const lines = briefLines(brief({ candidates: c })).lines
    expect(indexOf(lines, 'Reviewing (1)') < indexOf(lines, ' … svc #eeeeee')).toBe(true)
    indexOf(lines, 'To review (2)')
  })

  test('the run list ends after the last ▶ row\'s folder line, before the next row', () => {
    setLang('en')
    const { lines, listChars } = briefLines(brief())
    const text = lines.map(l => `${l}\n`).join('')
    const drawn = text.slice(0, listChars)
    expect(drawn.endsWith('folder to read: C:/w/api\n')).toBe(true)
    expect(drawn.includes('docs')).toBe(false)
  })

  test('one card per reviewed exchange: its session, counts and times, then only the groups it has', () => {
    setLang('en')
    const cards = briefBlocks(brief()).blocks.filter(b => b.card)
    expect(cards.length).toBe(1)
    const card = cards[0]!.lines.map(l => l.text)
    expect(card[0]).toBe('api-server #aaaaaa · ✅1 ❓1 ❌0')
    expect(card[1]).toBe('asked 13:00 · answered 13:30 (30 min later) · reviewed 13:40')
    expect(card.some(l => l.includes('✅ Confirmed (1)'))).toBe(true)
    expect(card.some(l => l.includes('❓ Needs checking (1)'))).toBe(true)
    expect(card.some(l => l.includes('Dismissed'))).toBe(false)
    expect(card.some(l => l === '    • “all tests pass” — no evidence · a read-only tool cannot see test results')).toBe(true)
  })

  test('an answer matched by time only says so, on its row and on its card', () => {
    setLang('en')
    const b = brief()
    const lines = briefLines(brief({ candidates: b.candidates.map(c => (c.willRun ? { ...c, inferred: true } : c)), rows: b.rows.map(r => ({ ...r, inferred: true })) })).lines
    indexOf(lines, ' ▶ api-server #bbbbbb · matched by time only')
    indexOf(lines, 'api-server #aaaaaa · matched by time only · ✅1 ❓1 ❌0')
  })

  test('tones: verdict groups in success, warning and error; ▶ rows stand out; times and folders in the body colour; hints quiet', () => {
    setLang('en')
    const all = briefBlocks(brief()).blocks.flatMap(b => b.lines)
    const tone = (s: string) => all.find(l => l.text.includes(s))?.tone
    expect(tone('✅ Confirmed')).toBe('ok')
    expect(tone('❓ Needs checking')).toBe('warn')
    expect(tone(' ▶ api-server')).toBe('run')
    expect(tone('folder to read: C:/w/api')).toBe('text')
    expect(tone('asked 14:05')).toBe('text')
    expect(tone(t('runHint'))).toBe('dim')
    expect(tone(' ✗ home')).toBe('bad')
    expect(tone('agent-debrief · brief')).toBe('title')
  })

  test('times the pane cannot trust are left out, never drawn wrong', () => {
    setLang('en')
    const c = { bundleKey: 'k', peer: 'p', target: 'C:/w/p', willRun: true }
    // No asking time: the answer time without a gap.
    const noAsk = briefLines(brief({ candidates: [{ ...c, answeredAt: at(20, 14, 21) }], rows: [] })).lines
    indexOf(noAsk, '     answered 14:21')
    expect(noAsk.some(l => l.includes('answered 14:21 ('))).toBe(false)
    // A time past what Date can hold, or a negative one: no time line at all.
    const bad = briefLines(brief({ candidates: [{ ...c, askedAt: 9e15, answeredAt: -5 }], rows: [] })).lines
    expect(bad.some(l => l.includes('NaN') || l.includes('asked') || l.includes('answered'))).toBe(false)
  })

  test('nothing yet: the pane says how to use it; a value written before times existed still draws', () => {
    setLang('en')
    const empty = briefLines(brief({ rows: [], candidates: [], done: 0, running: 0, remaining: 0, refused: 0 })).lines.join('\n')
    expect(empty.includes(t('emptyTitle'))).toBe(true)
    expect(empty.includes(t('emptyStep2'))).toBe(true)
    // Before /debrief nothing is known yet: the guide without "nothing to review".
    const none = briefLines(null).lines.join('\n')
    expect(none.includes(t('emptyStep1'))).toBe(true)
    expect(none.includes(t('emptyTitle'))).toBe(false)
    const old = briefLines({ at: NOW, done: 0, running: 0, remaining: 1, rows: [], candidates: [{ bundleKey: 'k', peer: 'p', target: 'C:/w/p', willRun: true }] })
    expect(old.lines.some(l => l === ' ▶ p')).toBe(true)
    expect(old.lines.some(l => l.includes('asked'))).toBe(false)
    expect(old.lines[1]).toBe('Reviewed 0 · reviewing 0 · to review 1')
  })

  test('Korean: the same pane in Korean', () => {
    try {
      setLang('ko')
      const out = briefLines(brief()).lines.join('\n')
      expect(out.includes('검토 끝 1개 · 검토 중 1개 · 검토할 답 2개 · 시작하지 않는 답 1개')).toBe(true)
      expect(out.includes('부탁 14:05 · 답 14:21 (16분 뒤)')).toBe(true)
      expect(out.includes('검토할 답 (2)')).toBe(true)
      expect(out.includes('읽을 폴더: C:/w/api')).toBe(true)
      expect(out.includes(' ✗ home #dddddd — 홈 폴더')).toBe(true)
      expect(out.includes('✅ 확인됨 (1)')).toBe(true)
    } finally {
      setLang('en')
    }
  })
})

describe('panes: the map', () => {
  const map: MapView = {
    at: NOW,
    sessions: 3,
    selfTag: 'ffffff',
    edges: [
      { from: 'main', to: 'api-server', sentAt: at(20, 14, 5), answeredAt: at(20, 14, 21), undelivered: false, inferred: false, old: false, review: '✅2 ❓1 ❌0', fromTag: 'ffffff', toTag: 'bbbbbb', fromSelf: true, toSelf: false },
      { from: 'main', to: 'docs', sentAt: at(20, 14, 10), undelivered: false, inferred: false, old: false, fromTag: 'ffffff', toTag: 'cccccc', fromSelf: true },
      { from: 'main', to: 'peer', sentAt: at(20, 14, 12), undelivered: true, inferred: false, old: false, fromTag: 'ffffff', fromSelf: true },
    ],
  }

  test('this session is named once at the top; each arrow: the other session with its tag, when asked and answered, how long after, the review', () => {
    setLang('en')
    const out = mapLines(map)
    expect(out[0]).toBe('agent-debrief · map · updated 14:32')
    expect(out[1]).toBe('this session is #ffffff')
    expect(out.includes('this session ──asked 14:05──▶ api-server #bbbbbb')).toBe(true)
    expect(out.includes('     answered 14:21 (16 min later)')).toBe(true)
    expect(out.includes('     review: ✅2 ❓1 ❌0')).toBe(true)
    expect(out.includes('     no answer yet')).toBe(true)
    expect(out.includes('     ✗ not delivered')).toBe(true)
    expect(out.some(l => l.includes('this session #'))).toBe(false)
  })

  test('tones: answered in success, waiting in warning, not delivered in error, the review in the body colour', () => {
    setLang('en')
    const all = mapBlocks(map).flatMap(b => b.lines)
    expect(all.find(l => l.text.includes('answered 14:21'))?.tone).toBe('ok')
    expect(all.find(l => l.text.includes('no answer yet'))?.tone).toBe('warn')
    expect(all.find(l => l.text.includes('not delivered'))?.tone).toBe('bad')
    expect(all.find(l => l.text.includes('review: ✅2'))?.tone).toBe('text')
  })

  test('no arrows: the map says so, and map all still shows the unlinked count', () => {
    setLang('en')
    const out = mapLines({ at: NOW, sessions: 1, edges: [], unlinked: 2 }).join('\n')
    expect(out.includes(t('emptyMap'))).toBe(true)
    expect(out.includes(tf('unlinked', 2))).toBe(true)
  })

  test('an arrow whose time cannot be trusted is drawn without a time, never "NaN"', () => {
    setLang('en')
    const bad: MapView = { at: NOW, sessions: 2, edges: [{ from: 'main', to: 'x', sentAt: 9e15, undelivered: true, inferred: false, old: false, fromSelf: true }] }
    const out = mapLines(bad)
    expect(out.includes('this session ──asked──▶ x')).toBe(true)
    expect(out.some(l => l.includes('NaN'))).toBe(false)
  })

  test('dates: another day is drawn with its date', () => {
    expect(when(at(19, 9, 0), NOW)).toBe('11/19 09:00')
    expect(when(at(20, 9, 0), NOW)).toBe('09:00')
  })

  test('Korean: the same map in Korean', () => {
    try {
      setLang('ko')
      const out = mapLines(map)
      expect(out[0]).toBe('agent-debrief · 협업 지도 · 14:32 갱신')
      expect(out[1]).toBe('이 세션은 #ffffff')
      expect(out.includes('이 세션 ──부탁 14:05──▶ api-server #bbbbbb')).toBe(true)
      expect(out.includes('     답 14:21 (16분 뒤)')).toBe(true)
      expect(out.includes('     검토: ✅2 ❓1 ❌0')).toBe(true)
      expect(out.includes('     아직 답 없음')).toBe(true)
      expect(out.includes('     ✗ 전달 안 됨')).toBe(true)
    } finally {
      setLang('en')
    }
  })
})

describe('panes: spans', () => {
  test('within a minute, minutes, hours and minutes, days and hours, in both languages; no gap when the start is unknown', () => {
    const gap = (ms: number | null) => tf('answeredAt', 'x', ms)
    try {
      setLang('en')
      expect(gap(30_000)).toBe('answered x (within a minute)')
      expect(gap(-5)).toBe('answered x (within a minute)')
      expect(gap(60 * 60_000)).toBe('answered x (1 h later)')
      expect(gap(125 * 60_000)).toBe('answered x (2 h 5 min later)')
      expect(gap(26 * 3600_000)).toBe('answered x (1 d 2 h later)')
      expect(gap(null)).toBe('answered x')
      setLang('ko')
      expect(gap(125 * 60_000)).toBe('답 x (2시간 5분 뒤)')
      expect(gap(30_000)).toBe('답 x (1분 안에)')
      expect(gap(null)).toBe('답 x')
    } finally {
      setLang('en')
    }
  })
})

describe('panes: through the plugin', () => {
  const env = (s: string) => `<cross-session-message from="x" from-name="peer" from-mode="m"> ${s} </cross-session-message>`
  const REQ = 'Please check the login handler returns 429 on repeated failure.'
  const ANS = 'Done: src/auth.ts returns 429 after five failures, see line 88.'
  const REQ2 = 'Please also check the docs mention the rate limit window.'
  const ANS2 = 'Done: docs/limits.md now names the 15 minute window.'
  /** Ledger keys end in a 6-character suffix: four letters plus the two digits of n (10 or 20). `cwd` null: folder unknown. */
  const exchange = (n: number, req: string, ans: string, answerCwd: string | null = TARGET) => ({
    [`msg:${ME}:${n}-aaaa${n}`]: { kind: 'sent', at: n, session: ME, cwd: ROOT, toName: 'answerer', text: req, truncated: false },
    [`msg:${PEER}:${n + 1}-bbbb${n}`]: { kind: 'received', at: n + 1, session: PEER, cwd: answerCwd, text: env(req), truncated: false },
    [`msg:${PEER}:${n + 2}-cccc${n}`]: { kind: 'sent', at: n + 2, session: PEER, cwd: answerCwd, toName: 'main', text: ans, truncated: false },
    [`msg:${ME}:${n + 3}-dddd${n}`]: { kind: 'received', at: n + 3, session: ME, cwd: ROOT, text: env(ans), truncated: false },
  })
  const endTurn = ($: any) => $.turn.complete({ answer: 'ok', reason: 'answer', durationMs: 1, isAborted: false, turnId: 't' } as never)
  /**
   * The notice runs after the hook has answered and hashes the bundles (real async work the mocked clock does not
   * see): wait until `done` holds, in real time, at most 3 s. For "no notice" the wait is a fixed 300 ms.
   */
  const waitFor = async (w: { clock: { advance: (ms: number) => Promise<unknown> } }, done: () => boolean, ms = 3000) => {
    // The test runtime has a real timer; the plugin's type settings do not declare it.
    const sleep = (globalThis as unknown as { setTimeout: (f: () => void, ms: number) => unknown }).setTimeout
    const end = Date.now() + ms
    while (!done() && Date.now() < end) {
      await w.clock.advance(10)
      await new Promise<void>(r => sleep(r, 5))
    }
  }

  test('an answer waiting for review: one count-only notification; the same count again: none; one more answer: notified again', async ($, on) => {
    resetReady()
    const w = world(on, { store: exchange(10, REQ, ANS) })
    on('turn.complete', (_, e) => ({ text: (e as { answer: string }).answer }) as never)
    await endTurn($)
    await waitFor(w, () => w.notes.length >= 1)
    expect(w.notes).toEqual([tf('readyToReview', 1)])
    await endTurn($)
    await waitFor(w, () => false, 300)
    expect(w.notes.length).toBe(1)
    for (const [k, v] of Object.entries(exchange(20, REQ2, ANS2))) w.store.set(k, v)
    await endTurn($)
    await waitFor(w, () => w.notes.length >= 2)
    expect(w.notes).toEqual([tf('readyToReview', 1), tf('readyToReview', 2)])
    // Counts only: no folder, session or message text, and short.
    for (const n of w.notes) {
      expect(/answerer|login|docs|C:|\/w\//.test(n)).toBe(false)
      expect(n.length <= 60).toBe(true)
    }
  })

  test('an answer whose folder will not start (unknown folder) brings no notification', async ($, on) => {
    resetReady()
    const w = world(on, { store: exchange(10, REQ, ANS, null) })
    on('turn.complete', (_, e) => ({ text: (e as { answer: string }).answer }) as never)
    await endTurn($)
    // Counts run one after another: once a later answer's notice is in, this turn's count has finished too.
    for (const [k, v] of Object.entries(exchange(20, REQ2, ANS2))) w.store.set(k, v)
    await endTurn($)
    await waitFor(w, () => w.notes.length >= 1)
    expect(w.notes).toEqual([tf('readyToReview', 1)])
  })

  test('a refresh after a review ends drops its running row, and the head counts the rows drawn', async ($, on) => {
    resetReady()
    const shown: BriefView = {
      at: 1,
      done: 0,
      running: 1,
      remaining: 1,
      refused: 0,
      rows: [],
      listId: 'shown0000001',
      candidates: [
        { bundleKey: `${ME}|${PEER}|msg:${ME}:10-aaaa10`, peer: 'answerer', target: TARGET, willRun: true },
        { bundleKey: 'gone|gone|gone', peer: 'svc', target: 'C:/w/svc', note: '지난 run: 검토 중', running: true, willRun: false },
      ],
    }
    const w = world(on, { store: exchange(10, REQ, ANS), state: { brief: shown } })
    on('session.start', (_, e) => ({ cwd: (e as { cwd: string }).cwd }) as never)
    await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true } as never)
    const after = w.state.get('brief') as BriefView
    expect(after.listId).toBe('shown0000001')
    expect(after.candidates.map(c => c.peer)).toEqual(['answerer'])
    expect([after.running, after.remaining, after.refused]).toEqual([0, 1, 0])
  })

  test('Korean: the notification in Korean', { options: { language: 'ko' } }, async ($, on) => {
    resetReady()
    const w = world(on, { store: exchange(10, REQ, ANS) })
    on('turn.complete', (_, e) => ({ text: (e as { answer: string }).answer }) as never)
    await endTurn($)
    await waitFor(w, () => w.notes.length >= 1)
    expect(w.notes).toEqual(['agent-debrief: 검토할 답 1개 — /debrief 를 치세요'])
  })

  test('the drawn pane carries the tones as theme colours, and a result as a bordered card', async ($, on) => {
    resetReady()
    // A second exchange already reviewed: its result is drawn as a card.
    const rev = {
      'rev:panecard0001': {
        status: 'done', session: ME, target: TARGET, bundleKey: `${ME}|${PEER}|msg:${ME}:20-aaaa20`, fingerprint: 'f', startedAt: 30, finishedAt: 40, calls: 1,
        verdicts: [{ n: 1, claim: 'docs name the window', verdict: 'dismissed', evidence: 'docs/limits.md:3', reason: 'no window there' }],
      },
    }
    world(on, { store: { ...exchange(10, REQ, ANS), ...exchange(20, REQ2, ANS2), ...rev } })
    await $.command.run({ command: 'debrief', args: '', origin: { kind: 'composer' }, presentation: {} } as never)
    const ui = await $.ui.mount({ plugin: 'agent-debrief', surface: 'terminal', component: 'Pane', requestId: 'debrief-brief', props: { title: 't', isFocused: false, bodyColumns: 120, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} } } as never)
    const title = await ui.find({ type: 'Text', text: /agent-debrief · brief · updated/ })
    expect(title?.props.color).toBe('claude')
    const run = await ui.find({ type: 'Text', text: /▶ \S+ #/ })
    expect(run?.props.color).toBe('suggestion')
    const dismissed = await ui.find({ type: 'Text', text: /❌ Dismissed \(1\)/ })
    expect(dismissed?.props.color).toBe('error')
    const cards = (await ui.findAll({ type: 'Box' })).filter(b => b.props.borderStyle === 'round')
    expect(cards.length).toBe(1)
    expect(cards[0]?.text.includes('✅0 ❓0 ❌1')).toBe(true)
    await ui.unmount()
  })
})
