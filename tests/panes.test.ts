// DESIGN.md §④ brief and §⑤ map as drawn: times, session tags, groups, one card per result, tones, the empty
// state, and the count-only notification when answers arrive. Synthetic data only.
import { describe, expect, test } from 'claude-code/testing'

import type { BriefView, MapView } from '../types'
import { resetReady } from '../src/brief/command'
import { briefBlocks, briefLines, mapBlocks, mapLines, when } from '../src/brief/render'
import { label, setLang, t, tf } from '../src/i18n'
import { cells } from './fixtures/text'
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

/** Index of the first line that is `run[0]` with the rest of `run` on the lines after it; fails the test when there is none. */
const runAt = (lines: string[], run: string[]) => {
  const i = lines.findIndex((_, k) => run.every((r, j) => lines[k + j] === r))
  if (i < 0) expect(lines).toContain(run.join(' | '))
  return i
}

describe('panes: the brief', () => {
  test('times: hh:mm today, MM/DD on another day, the gap from asking to answering; session tags tell sessions apart', () => {
    setLang('en')
    const out = briefLines(brief()).lines.join('\n')
    const lines = briefLines(brief()).lines
    // One time per line, and the folder under its label, so a pane about 45 columns wide breaks nothing.
    runAt(lines, [' ▶ api-server #bbbbbb', '     asked 14:05', '     answered 14:21 (16 min later)', '     folder to read:', '     C:/w/api'])
    runAt(lines, [' · docs #cccccc', '     asked 11/19 09:00', '     answered 11/19 11:05 (2 h 5 min later)', '     folder to read:', '     C:/w/docs'])
    expect(out.includes('agent-debrief · brief · updated 14:32')).toBe(true)
  })

  test('one count: the head says what the sections show (to review = rows that can start, won\'t start apart)', () => {
    setLang('en')
    const lines = briefLines(brief()).lines
    expect(lines.slice(1, 3)).toEqual(['Reviewed 1 · reviewing 1 · to review 2', "Won't start 1"])
    indexOf(lines, 'To review (2)')
    indexOf(lines, "Won't start (1)")
    expect(briefLines(brief({ refused: 0 })).lines.slice(1, 3)).toEqual(['Reviewed 1 · reviewing 1 · to review 2', ''])
  })

  test('groups: ▶ rows first under "To review", refusals under "Won\'t start", running reviews with their start time', () => {
    setLang('en')
    const lines = briefLines(brief()).lines
    expect(indexOf(lines, 'To review (2)') < indexOf(lines, ' ▶ api-server')).toBe(true)
    expect(indexOf(lines, ' ▶ api-server') < indexOf(lines, ' · docs')).toBe(true)
    expect(indexOf(lines, ' · docs') < indexOf(lines, "Won't start (1)")).toBe(true)
    // The reason on the line under the session.
    runAt(lines, [' ✗ home #dddddd', '     home folder', ''])
    expect(indexOf(lines, 'Reviewing (1)') < indexOf(lines, ' … svc #eeeeee')).toBe(true)
    runAt(lines, [' … svc #eeeeee', '     started 14:30'])
  })

  test('a running review stays under "Reviewing" when a later run notes it ("last run: reviewing")', () => {
    setLang('en')
    const c = brief().candidates.map(x => (x.running ? { ...x, note: '지난 run: 검토 중' } : x))
    const lines = briefLines(brief({ candidates: c })).lines
    expect(indexOf(lines, 'Reviewing (1)') < indexOf(lines, ' … svc #eeeeee')).toBe(true)
    indexOf(lines, 'To review (2)')
    // Its group says it is running: the note is not drawn again under it.
    expect(lines.some(l => l.includes('(last run'))).toBe(false)
  })

  test('the run list ends after the last ▶ row\'s folder line, before the next row', () => {
    setLang('en')
    const { lines, listChars } = briefLines(brief())
    const text = lines.map(l => `${l}\n`).join('')
    const drawn = text.slice(0, listChars)
    expect(drawn.endsWith('     folder to read:\n     C:/w/api\n')).toBe(true)
    expect(drawn.includes('docs')).toBe(false)
  })

  test('one card per reviewed exchange: its session, counts and times, then only the groups it has', () => {
    setLang('en')
    const cards = briefBlocks(brief()).blocks.filter(b => b.card)
    expect(cards.length).toBe(1)
    const card = cards[0]!.lines.map(l => l.text)
    expect(card.slice(0, 5)).toEqual(['api-server #aaaaaa', '✅1 ❓1 ❌0', 'asked 13:00', 'answered 13:30 (30 min later)', 'reviewed 13:40'])
    expect(cards[0]!.lines.slice(0, 2).map(l => l.tone)).toEqual(['head', 'head'])
    expect(card.some(l => l.includes('✅ Confirmed (1)'))).toBe(true)
    expect(card.some(l => l.includes('❓ Needs checking (1)'))).toBe(true)
    expect(card.some(l => l.includes('Dismissed'))).toBe(false)
    // Claim, evidence and reason each on a line of its own: the refuter's words never start after the plugin's.
    runAt(card, ['    • “all tests pass”', '      no evidence', '      a read-only tool cannot see test results'])
  })

  test('an answer matched by time only says so, on its row and on its card', () => {
    setLang('en')
    const b = brief()
    const lines = briefLines(brief({ candidates: b.candidates.map(c => (c.willRun ? { ...c, inferred: true } : c)), rows: b.rows.map(r => ({ ...r, inferred: true })) })).lines
    // After the answer it qualifies, as on the map.
    runAt(lines, [' ▶ api-server #bbbbbb', '     asked 14:05', '     answered 14:21 (16 min later)', '     matched by time only', '     folder to read:'])
    runAt(lines, ['api-server #aaaaaa', '✅1 ❓1 ❌0 · matched by time only'])
  })

  test('tones: verdict groups in success, warning and error; ▶ rows stand out; times and folders in the body colour; hints quiet', () => {
    setLang('en')
    const all = briefBlocks(brief()).blocks.flatMap(b => b.lines)
    const tone = (s: string) => all.find(l => l.text.includes(s))?.tone
    expect(tone('✅ Confirmed')).toBe('ok')
    expect(tone('❓ Needs checking')).toBe('warn')
    expect(tone(' ▶ api-server')).toBe('run')
    expect(tone('folder to read:')).toBe('text')
    expect(tone('     C:/w/api')).toBe('text')
    expect(all.find(l => l.text === '     home folder')?.tone).toBe('bad')
    // A note and the matched mark keep their row's tone.
    const b = brief()
    const marked = briefBlocks(brief({ candidates: b.candidates.map(c => ({ ...c, inferred: true, note: c.running ? c.note : '자리 없음' })) })).blocks.flatMap(x => x.lines)
    const after = (head: string, s: string) => marked.slice(marked.findIndex(l => l.text.startsWith(head))).find(l => l.text === s)?.tone
    expect(after(' ▶ api-server', '     (over the limit)')).toBe('run')
    expect(after(' ▶ api-server', '     matched by time only')).toBe('run')
    expect(after(' · docs', '     (over the limit)')).toBe('text')
    expect(after(' ✗ home', '     (over the limit)')).toBe('bad')
    expect(after(' ✗ home', '     matched by time only')).toBe('bad')
    expect(tone('asked 14:05')).toBe('text')
    // The hint is two lines in the table (45 columns): both quiet.
    for (const part of t('runHint').split('\n')) expect(all.find(l => l.text === part)?.tone).toBe('dim')
    expect(t('runHint').split('\n').length).toBe(2)
    expect(tone(' ✗ home')).toBe('bad')
    expect(tone('agent-debrief · brief')).toBe('title')
  })

  test('the run line warns unless that run started reviews and refused none; a value from before the flag still warns', () => {
    setLang('en')
    const runTone = (b: BriefView) => briefBlocks(b).blocks.flatMap(x => x.lines).find(l => l.text === b.runNote)?.tone
    expect(runTone(brief({ runNote: tf('runNote', 2, 0, 0), runNoteClear: true }))).toBe('text')
    expect(runTone(brief({ runNote: tf('runNote', 2, 0, 0) }))).toBe('warn')
    expect(runTone(brief({ runNote: tf('runNote', 1, 1, 0) }))).toBe('warn')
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
      const lines = briefLines(brief()).lines
      expect(lines.slice(1, 3)).toEqual(['검토 끝 1개 · 검토 중 1개 · 검토할 답 2개', '시작하지 않는 답 1개'])
      runAt(lines, [' ▶ api-server #bbbbbb', '     부탁 14:05', '     답 14:21 (16분 뒤)', '     읽을 폴더:', '     C:/w/api'])
      expect(out.includes('검토할 답 (2)')).toBe(true)
      runAt(lines, [' ✗ home #dddddd', '     홈 폴더'])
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
    // Each side starts a line of its own; the time asked is on the line under the arrow.
    runAt(out, ['this session', ' ──▶ api-server #bbbbbb', '     asked 14:05', '     answered 14:21 (16 min later)', '     review: ✅2 ❓1 ❌0'])
    runAt(out, ['this session', ' ──▶ docs #cccccc', '     asked 14:10', '     no answer yet'])
    runAt(out, ['this session', ' ──▶ peer', '     asked 14:12', '     ✗ not delivered'])
    expect(out.some(l => l.includes('this session #'))).toBe(false)
  })

  test('tones: answered in success, waiting in warning, not delivered in error, the review in the body colour', () => {
    setLang('en')
    const all = mapBlocks(map).flatMap(b => b.lines)
    expect(all.find(l => l.text.includes('answered 14:21'))?.tone).toBe('ok')
    expect(all.find(l => l.text.includes('no answer yet'))?.tone).toBe('warn')
    expect(all.find(l => l.text.includes('not delivered'))?.tone).toBe('bad')
    expect(all.find(l => l.text.includes('review: ✅2'))?.tone).toBe('text')
    const inferred = mapBlocks({ ...map, edges: [{ ...map.edges[0]!, inferred: true }] }).flatMap(b => b.lines)
    expect(inferred.find(l => l.text === '     matched by time only')?.tone).toBe('ok')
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
    runAt(out, ['this session', ' ──▶ x', '     ✗ not delivered'])
    expect(out.some(l => l.includes('NaN') || l.includes('asked'))).toBe(false)
  })

  test('an earlier ID of this session: "(earlier session)" ends the asked line, after the time, in both languages', () => {
    const old: MapView = { at: NOW, sessions: 2, edges: [{ from: 'main', to: 'docs', sentAt: at(18, 9, 1), answeredAt: at(18, 9, 30), undelivered: false, inferred: false, old: true, fromTag: 'aaaaaa', toTag: 'cccccc' }] }
    try {
      setLang('en')
      runAt(mapLines(old), ['main #aaaaaa', ' ──▶ docs #cccccc', '     asked 11/18 09:01 (earlier session)', '     answered 11/18 09:30 (29 min later)'])
      setLang('ko')
      runAt(mapLines(old), ['main #aaaaaa', ' ──▶ docs #cccccc', '     부탁 11/18 09:01 (이전)', '     답 11/18 09:30 (29분 뒤)'])
    } finally {
      setLang('en')
    }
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
      runAt(out, ['이 세션', ' ──▶ api-server #bbbbbb', '     부탁 14:05', '     답 14:21 (16분 뒤)', '     검토: ✅2 ❓1 ❌0'])
      runAt(out, ['이 세션', ' ──▶ docs #cccccc', '     부탁 14:10', '     아직 답 없음'])
      runAt(out, ['이 세션', ' ──▶ peer', '     부탁 14:12', '     ✗ 전달 안 됨'])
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
      runNote: tf('runNote', 1, 0, 0),
      runNoteClear: true,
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
    // The run line and its colour stay with the list they were drawn with.
    expect([after.runNote, after.runNoteClear]).toEqual([tf('runNote', 1, 0, 0), true])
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
    // The ▶ row (its session drawn by name since round 35, folder and tag before).
    const run = await ui.find({ type: 'Text', text: /^ ▶ \S+/ })
    expect(run?.props.color).toBe('suggestion')
    const dismissed = await ui.find({ type: 'Text', text: /❌ Dismissed \(1\)/ })
    expect(dismissed?.props.color).toBe('error')
    const cards = (await ui.findAll({ type: 'Box' })).filter(b => b.props.borderStyle === 'round')
    expect(cards.length).toBe(1)
    expect(cards[0]?.text.includes('✅0 ❓0 ❌1')).toBe(true)
    await ui.unmount()
  })
})

describe('panes: about 45 columns wide (a default terminal window, seen 2026-11-21)', () => {
  const COLS = 45
  /** A card's rounded border and its padding take two columns on each side (hooks/register.tsx). */
  const CARD = COLS - 4
  const LONG = 'C:/very/long/path/of/a/folder/that/runs/past/the/edge/of/a/narrow/pane'
  const T = 'abcdef'
  const NOTES = ['검토 끝 (그 뒤 새 답 있음)', '시간 지남 (실패)', '실패', ...['검토 중', '보여 준 뒤 바뀜', '자리 없음', '시작 실패'].map(x => `지난 run: ${x}`)]
  const REFUSALS = ['실제 경로 없음', '금지 이름', '드라이브 맨 위', '홈 폴더', '@ 있음', '이상한 글자', '홈들의 부모', '부탁한 쪽과 겹침', '폴더 모름', '폴더가 바뀜', '시스템 폴더', '링크 확인 실패']
  const STATUSES = ['검토 끝', '검토 끝 (그 뒤 새 답 있음)', '시간 지남 (실패)', '실패', '시작 실패']
  /** Two-digit counts, times on another day (NOW is the 20th), the longest gap that stays in hours (23 h 59 min). */
  const asked = at(18, 9, 1)
  const answered = at(19, 9, 0)
  /** A claim the answering session wrote, longer than the pane: the one verdict value here that may wrap. */
  const LONG_CLAIM = 'returns 429 after the fifth failed login in a row, see the handler'
  /** A reason the refuter wrote, longer than a card. */
  const LONG_REASON = 'the handler returns 429 only after the fifth failure within the window'
  const v = (n: number, claim: string, evidence = '근거 없음', reason = '검토 결과 형식 오류') => Array.from({ length: n }, () => ({ session: 'svc', claim, evidence, reason }))
  const wide: BriefView = {
    at: NOW,
    done: 10,
    running: 10,
    remaining: 10,
    refused: 10,
    rows: STATUSES.map((status, i) => ({
      peer: i === 0 ? '(폴더 모름)' : 'api-server',
      status,
      partial: true,
      overflow: true,
      confirmed: v(10, LONG_CLAIM, 'src/auth.ts:88', 'r'),
      // The format-error verdict is the plugin's own words throughout (result.ts): measured like any fixed line.
      needsCheck: [...v(1, '(주장 #0)'), ...v(9, '(주장 #12)', '근거 없음', LONG_REASON)],
      dismissed: v(10, 'c', 'docs/a.md:1', 'no such line'),
      askedAt: asked,
      answeredAt: answered,
      reviewedAt: at(19, 23, 59),
      sessionTag: T,
      inferred: true,
    })),
    candidates: [
      { bundleKey: 'r', peer: 'api-server', target: LONG, willRun: true, inferred: true, note: NOTES[0], askedAt: asked, answeredAt: answered, sessionTag: T },
      ...NOTES.map((note, i) => ({ bundleKey: `n${i}`, peer: 'docs-site', target: 'C:/w/docs-site', willRun: false, inferred: true, note, askedAt: asked, answeredAt: answered, sessionTag: T })),
      ...REFUSALS.map((refusal, i) => ({ bundleKey: `x${i}`, peer: 'home', target: '', refusal, willRun: false, inferred: true, note: NOTES[i % NOTES.length], askedAt: asked, answeredAt: answered, sessionTag: T })),
      { bundleKey: 's', peer: 'svc', target: 'C:/w/svc', note: '지난 run: 검토 중', running: true, willRun: false, inferred: true, askedAt: asked, answeredAt: answered, startedAt: at(19, 23, 59), sessionTag: T },
    ],
    listId: 'list45',
  }
  const wideMap: MapView = {
    at: NOW,
    sessions: 4,
    selfTag: T,
    unlinked: 10,
    edges: [
      { from: 'main', to: 'api-server', sentAt: asked, answeredAt: answered, undelivered: false, inferred: true, old: true, review: '✅10 ❓10 ❌10', fromTag: T, toTag: T },
      ...['검토 중…', '시간 지남 (실패)', '실패'].map(review => ({ from: 'main', to: 'svc', sentAt: asked, answeredAt: answered, undelivered: false, inferred: true, old: false, review, fromSelf: true, toTag: T })),
      { from: 'docs-site', to: 'main', sentAt: asked, undelivered: false, inferred: false, old: false, fromTag: T, toSelf: true },
      { from: 'main', to: 'worker', sentAt: asked, undelivered: true, inferred: false, old: true, fromTag: T },
    ],
  }
  /** The stored `run` line is written in the language of the run that wrote it. */
  const withNote = (): BriefView => ({ ...wide, runNote: tf('runNote', 10, 10, 10) })

  /** Lines that may run past the pane: only those holding a long value the plugin does not write (the path, the claim). */
  const exempt = (s: string) => s.trim() === LONG || s.includes(LONG_CLAIM) || s.includes(LONG_REASON)
  const tooWide = (lines: { text: string; card?: boolean }[]) =>
    lines.filter(l => !exempt(l.text) && cells(l.text) > (l.card ? CARD : COLS)).map(l => `${cells(l.text)}${l.card ? ' (card)' : ''} ${l.text}`)
  const flat = (blocks: { lines: { text: string }[]; card?: boolean }[]) => blocks.flatMap(b => b.lines.map(l => ({ text: l.text, card: b.card })))

  test('every fixed line of the brief and the map fits, in English and in Korean; a long folder path starts its own line', () => {
    try {
      for (const lang of ['en', 'ko'] as const) {
        setLang(lang)
        const all = [
          ...flat(briefBlocks(withNote()).blocks),
          ...flat(briefBlocks(null).blocks),
          ...flat(briefBlocks({ ...wide, rows: [], candidates: [] }).blocks),
          ...flat(mapBlocks(wideMap)),
          ...flat(mapBlocks(null)),
          ...flat(mapBlocks({ at: NOW, sessions: 1, edges: [], unlinked: 10 })),
        ]
        expect(tooWide(all)).toEqual([])
        // A value that may wrap begins a line: the path alone under its label, never after it.
        const lines = all.map(l => l.text)
        const path = lines.indexOf(`     ${LONG}`)
        expect(path > 0 && lines[path - 1] === `     ${t('reads')}`).toBe(true)
        expect(lines.some(l => l.includes(LONG) && l.trim() !== LONG)).toBe(false)
        // A long claim starts its verdict line, right after the bullet.
        expect(lines.filter(l => l.includes(LONG_CLAIM)).every(l => l === `    • “${LONG_CLAIM}”`)).toBe(true)
        // A long reason after a plugin claim and evidence starts its own line too.
        expect(lines.filter(l => l.includes(LONG_REASON)).every(l => l === `      ${LONG_REASON}`)).toBe(true)
        // The widest time line is drawn: another day and 23 h 59 min.
        expect(lines.includes(`     ${tf('answeredAt', when(answered, NOW), answered - asked)}`)).toBe(true)
        expect(when(answered, NOW).includes('/')).toBe(true)
        // Every stored code these panes draw is a measured line of its own, so none escapes the check.
        const missing = [
          ...NOTES.map(n => `     (${label(n)})`),
          ...REFUSALS.map(r => `     ${label(r)}`),
          ...STATUSES.slice(1).map(s => label(s)),
        ].filter(l => !lines.includes(l))
        expect(missing).toEqual([])
        // An earlier ID's arrow: the time asked, then the mark, on one line.
        expect(lines.includes(`     ${tf('askedAt', when(asked, NOW))} ${t('earlier')}`)).toBe(true)
      }
    } finally {
      setLang('en')
    }
  })

  const PANE45 = (requestId: string) =>
    ({ plugin: 'agent-debrief', surface: 'terminal', component: 'Pane', requestId, props: { title: 't', isFocused: false, bodyColumns: COLS, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} } }) as never
  type Found = { text: string; props: Record<string, unknown>; children: unknown[] }
  /** Each drawn Text, and whether it sits in a bordered card. */
  const drawnLines = async (ui: { findAll: (q: { type: string }) => Promise<Found[]> }) => {
    // A card's children are its Text rows as plain data: their own string children are the row's text.
    const rowText = (c: unknown) => ((c as { children?: unknown[] }).children ?? []).filter(x => typeof x === 'string').join('')
    const cardTexts = new Set(
      (await ui.findAll({ type: 'Box' }))
        .filter(b => b.props.borderStyle === 'round')
        .flatMap(b => b.children.map(rowText)),
    )
    return (await ui.findAll({ type: 'Text' })).map(x => ({ text: x.text, card: cardTexts.has(x.text) }))
  }
  const mounted = async ($: any, on: any) => {
    resetReady()
    world(on, { state: { brief: withNote(), map: wideMap } })
    const out: { text: string; card?: boolean }[] = []
    for (const id of ['debrief-brief', 'debrief-map']) {
      const ui = await $.ui.mount(PANE45(id))
      out.push(...(await drawnLines(ui)))
      await ui.unmount()
    }
    return out
  }

  test('both panes mounted 45 columns wide: no drawn line is wider than the pane, a card\'s line than the card', async ($, on) => {
    const out = await mounted($, on)
    expect(out.length > 100).toBe(true)
    expect(out.some(l => l.card)).toBe(true)
    expect(out.some(l => l.text.includes(t('toReviewHead')))).toBe(true)
    expect(tooWide(out)).toEqual([])
  })

  test('Korean: both panes mounted 45 columns wide', { options: { language: 'ko' } }, async ($, on) => {
    const out = await mounted($, on)
    expect(out.some(l => l.card)).toBe(true)
    expect(out.some(l => l.text.includes('검토할 답 ('))).toBe(true)
    expect(tooWide(out)).toEqual([])
  })
})
