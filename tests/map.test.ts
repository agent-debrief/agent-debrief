// DESIGN.md §⑤ map: each exchange is drawn once, review counts stay, "(이전)" is an earlier ID of this session.
// Synthetic data only.
import { describe, expect, test } from 'claude-code/testing'

import { buildMap } from '../src/brief/views'
import { fakeEngine } from './fixtures/fake-engine'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const A0 = '33333333-3333-4333-8333-333333333333'
const ASK = '/w/asker'
const ANS = '/w/answerer'
let seq = 0
const keyOf = (session: string, at: number) => `msg:${session}:${at}-${String(seq++).padStart(6, '0')}`
const envelope = (text: string) => `<cross-session-message from="x" from-name="peer" from-mode="prompting">\n${text}\n</cross-session-message>`
type Entry = [string, Record<string, unknown>]
const sent = (session: string, at: number, text: string, cwd: string, delivered = true): Entry => [
  keyOf(session, at),
  { kind: 'sent', at, session, cwd, text, truncated: false, toName: 'peer', delivery: { isDelivered: delivered } },
]
const recv = (session: string, at: number, text: string, cwd: string): Entry => [keyOf(session, at), { kind: 'received', at, session, cwd, text: envelope(text), truncated: false }]
/** A send from `from` (in `fromCwd`) at `at`, received by `to` (in `toCwd`) at `at + 1000`. */
const msg = (from: string, fromCwd: string, to: string, toCwd: string, at: number, text: string): Entry[] => [sent(from, at, text, fromCwd), recv(to, at + 1000, text, toCwd)]
const rev = (bundleKey: string): Entry => [
  'rev:mapreview001',
  { status: 'done', session: A, target: 'C:/w/answerer', bundleKey, fingerprint: 'f', startedAt: 90_000, finishedAt: 91_000, calls: 1, verdicts: [{ n: 1, claim: 'c', verdict: 'confirmed', evidence: 'a:1', reason: 'r' }] },
]

const Q1 = 'Please read src/limiter.js and tell me the MAX_ATTEMPTS value.'
const N1 = 'MAX_ATTEMPTS is 5 in src/limiter.js line 4, so the sixth failure is blocked.'
const Q2 = 'Which port does src/config.js set for the server, please check it.'
const N2 = 'The port is 8080 in src/config.js line 4, the host is 127.0.0.1.'

/** Opens the map as `session`, whose folder ($.session.root()) is `root` (the asker folder unless B opens it). */
const map = async (entries: Entry[], session = A, all = false, root = session === B ? ANS : ASK) => {
  const f = fakeEngine(Object.fromEntries(entries), 100_000)
  return buildMap(f.$, session, root, 100_000, all)
}
const shape = (v: Awaited<ReturnType<typeof map>>) => v.edges.map(e => [e.from, e.to, e.answeredAt ?? null, e.review ?? null, e.old])

describe('map: each exchange is drawn once', () => {
  test('A asks, B replies with SendMessage: one arrow A→B with its answer, no reverse arrow', async () => {
    const view = await map([...msg(A, ASK, B, ANS, 1000, Q1), ...msg(B, ANS, A, ASK, 3000, N1)])
    expect(shape(view)).toEqual([['main', 'answerer', 4000, null, false]])
  })

  test('a request with no answer yet is drawn with no answer', async () => {
    const view = await map([...msg(A, ASK, B, ANS, 1000, Q1)])
    expect(shape(view)).toEqual([['main', 'answerer', null, null, false]])
  })

  test('B asks first and A replies: one arrow B→A with its answer; A’s reply is not drawn as A’s request', async () => {
    const view = await map([...msg(B, ANS, A, ASK, 1000, Q1), ...msg(A, ASK, B, ANS, 3000, N1)])
    expect(shape(view)).toEqual([['answerer', 'main', 4000, null, false]])
  })

  test('two rounds: both of A’s requests with their answers, neither reply drawn again', async () => {
    const view = await map([...msg(A, ASK, B, ANS, 1000, Q1), ...msg(B, ANS, A, ASK, 3000, N1), ...msg(A, ASK, B, ANS, 5000, Q2), ...msg(B, ANS, A, ASK, 7000, N2)])
    expect(shape(view)).toEqual([
      ['main', 'answerer', 4000, null, false],
      ['main', 'answerer', 8000, null, false],
    ])
  })

  test('A writes again after B’s reply, with no answer yet: that note is a reply, not a new unanswered arrow', async () => {
    // From B's side N1 opens a bundle answered by A's N2, so N2 is a reply; A's own unanswered N2 is skipped,
    // and B's bundle is skipped because N1 is already drawn as the answer to Q1.
    const view = await map([...msg(A, ASK, B, ANS, 1000, Q1), ...msg(B, ANS, A, ASK, 3000, N1), ...msg(A, ASK, B, ANS, 5000, N2)])
    expect(shape(view)).toEqual([['main', 'answerer', 4000, null, false]])
  })

  test('B speaks first, then A asks and B answers: A’s bundle is drawn with its review counts; B’s last reply is not drawn as "답 없음"', async () => {
    const entries = [...msg(B, ANS, A, ASK, 1000, Q1), ...msg(A, ASK, B, ANS, 3000, N1), ...msg(B, ANS, A, ASK, 5000, N2)]
    const aBundle = `${A}|${B}|${entries[2]![0]}`
    const view = await map([...entries, rev(aBundle)])
    expect(shape(view)).toEqual([
      ['answerer', 'main', 4000, null, false],
      ['main', 'answerer', 6000, '✅1 ❓0 ❌0', false],
    ])
    expect(view.edges.some(e => e.from === 'answerer' && e.answeredAt === undefined)).toBe(false)
  })

  test('the same exchange seen from B: B’s own answered bundle first, B’s reply not drawn as "답 없음"; A’s reviewed bundle still drawn', async () => {
    const entries = [...msg(B, ANS, A, ASK, 1000, Q1), ...msg(A, ASK, B, ANS, 3000, N1), ...msg(B, ANS, A, ASK, 5000, N2)]
    const unreviewed = await map(entries, B)
    expect(shape(unreviewed)).toEqual([['main', 'asker', 4000, null, false]])
    const reviewed = await map([...entries, rev(`${A}|${B}|${entries[2]![0]}`)], B)
    expect(shape(reviewed)).toEqual([
      ['main', 'asker', 4000, null, false],
      ['asker', 'main', 6000, '✅1 ❓0 ❌0', false],
    ])
  })

  test('crossing sends: each message is drawn once', async () => {
    // B→A X; A→B L1; B→A Z (crosses L1); A→B L2. From A's side L1 and L2 are one unanswered bundle.
    const X = 'Starting on the limiter now, I will report what I find.'
    const Z = 'Found it: the window is sixty seconds in src/limiter.js line 5.'
    const view = await map([
      sent(B, 100, X, ANS),
      recv(A, 200, X, ASK),
      sent(A, 1000, Q1, ASK),
      recv(B, 1100, Q1, ANS),
      sent(B, 1050, Z, ANS),
      recv(A, 1060, Z, ASK),
      sent(A, 1070, Q2, ASK),
      recv(B, 1200, Q2, ANS),
    ])
    expect(shape(view)).toEqual([
      ['answerer', 'main', 1100, null, false],
      ['answerer', 'main', 1200, null, false],
    ])
  })

  test('"(이전)" marks only an earlier session ID that worked in this session’s folder, not a live peer', async () => {
    const view = await map([...msg(A0, ASK, B, ANS, 1000, Q1), ...msg(B, ANS, A0, ASK, 3000, N1), ...msg(A, ASK, B, ANS, 5000, Q2), ...msg(B, ANS, A, ASK, 7000, N2)])
    expect(shape(view)).toEqual([
      ['asker', 'answerer', 4000, null, true],
      ['main', 'answerer', 8000, null, false],
    ])
  })

  test('"(이전)" right after /clear: the new ID has no records yet, the earlier ID’s bundle is still marked', async () => {
    const view = await map([...msg(A0, ASK, B, ANS, 1000, Q1), ...msg(B, ANS, A0, ASK, 3000, N1)])
    expect(shape(view)).toEqual([['asker', 'answerer', 4000, null, true]])
  })

  test('another live session in the same folder is not "(이전)": its records overlap this session’s', async () => {
    const C = '44444444-4444-4444-8444-444444444444'
    const view = await map([...msg(A, ASK, B, ANS, 1000, Q1), ...msg(B, ANS, A, ASK, 3000, N1), ...msg(C, ASK, B, ANS, 2500, Q2), ...msg(B, ANS, C, ASK, 5000, N2)])
    expect(shape(view)).toEqual([
      ['main', 'answerer', 4000, null, false],
      ['asker', 'answerer', 6000, null, false],
    ])
  })

  test('a session in the same folder that asked this one is a live peer, not "(이전)", even before any reply', async () => {
    const view = await map([...msg(A, ASK, B, ASK, 1000, Q1)], B, false, ASK)
    expect(shape(view)).toEqual([['asker', 'main', null, null, false]])
  })

  test('"(이전)" compares Windows folders without case, slash kind or a trailing slash, the drive root too', async () => {
    const one = await map([...msg(A0, 'C:\\Work\\Asker\\', B, 'C:\\Work\\Answerer', 1000, Q1)], A, false, 'c:/work/asker')
    expect(one.edges[0]?.old).toBe(true)
    const root = await map([...msg(A0, 'C:\\', B, 'C:\\Work\\Answerer', 1000, Q1)], A, false, 'c:/')
    expect(root.edges[0]?.old).toBe(true)
    const other = await map([...msg(A0, 'C:\\Work\\Other', B, 'C:\\Work\\Answerer', 1000, Q1)], A, false, 'c:/work/asker')
    expect(other.edges[0]?.old).toBe(false)
  })

  test('three sessions, A asks B and B asks C: A→B and B→C are drawn with their answers, neither reply again', async () => {
    const C = '44444444-4444-4444-8444-444444444444'
    const HELP = '/w/helper'
    const view = await map([...msg(A, ASK, B, ANS, 1000, Q1), ...msg(B, ANS, C, HELP, 3000, Q2), ...msg(C, HELP, B, ANS, 5000, N2), ...msg(B, ANS, A, ASK, 7000, N1)])
    expect(shape(view)).toEqual([
      ['main', 'answerer', 8000, null, false],
      ['answerer', 'helper', 6000, null, false],
    ])
  })

  test('an undelivered send of an earlier ID in this folder is marked "(이전)"', async () => {
    const view = await map([sent(A0, 1000, Q1, ASK, false)])
    expect(view.edges[0]?.undelivered).toBe(true)
    expect(view.edges[0]?.old).toBe(true)
  })

  test('map all from a session that never sent still counts its unlinked entries', async () => {
    const view = await map([sent(A, 1000, 'short one', ASK), recv(B, 2000, 'short one', ANS)], B, true)
    expect(view.unlinked).toBe(2)
  })

  test('two rounds seen from the answering session: its reply opens its own answered bundle (as its brief has it)', async () => {
    // B's brief bundles B's N1 with A's Q2 as its answer, so B's map draws that first; A's second round then
    // has its request drawn already. This is the stated limit of §⑤ for the answering side.
    const view = await map([...msg(A, ASK, B, ANS, 1000, Q1), ...msg(B, ANS, A, ASK, 3000, N1), ...msg(A, ASK, B, ANS, 5000, Q2), ...msg(B, ANS, A, ASK, 7000, N2)], B)
    expect(shape(view)).toEqual([
      ['asker', 'main', 4000, null, false],
      ['main', 'asker', 6000, null, false],
    ])
  })

  test('an inferred answer ("출처 모름") keeps its (추정) mark next to the skip rules', async () => {
    const view = await map([...msg(A, ASK, B, ANS, 1000, Q1), recv(A, 4000, N1, ASK)])
    expect(view.edges.length).toBe(1)
    expect(view.edges[0]?.inferred).toBe(true)
    expect(view.edges[0]?.answeredAt).toBe(4000)
  })

  test('"(이전)" works when this session’s folder is a POSIX root', async () => {
    const view = await map([...msg(A0, '/', B, ANS, 1000, Q1)], A, false, '/')
    expect(view.edges[0]?.old).toBe(true)
  })

  test('an undelivered send is drawn as undelivered', async () => {
    const view = await map([sent(A, 1000, Q1, ASK, false)])
    expect(view.edges.length).toBe(1)
    expect(view.edges[0]?.undelivered).toBe(true)
    expect(view.edges[0]?.old).toBe(false)
  })

  test('a failed send sent again: the delivered send carries the arrow and its answer; the failed one stays ⏸', async () => {
    const view = await map([sent(A, 1000, Q1, ASK, false), ...msg(A, ASK, B, ANS, 2000, Q1), ...msg(B, ANS, A, ASK, 4000, N1)])
    expect(view.edges.map(e => [e.from, e.to, e.sentAt, e.answeredAt ?? null, e.undelivered])).toEqual([
      ['main', 'peer', 1000, null, true],
      ['main', 'answerer', 2000, 5000, false],
    ])
    // map all counts the failed send as an unlinked record (it reached no one). The count was 1 before the fix
    // too (the resend was the unlinked one then): this line pins the count, the edges above pin the fix.
    expect((await map([sent(A, 1000, Q1, ASK, false), ...msg(A, ASK, B, ANS, 2000, Q1)], A, true)).unlinked).toBe(1)
  })

  test('a send reported not delivered that arrived anyway is drawn once, as the exchange, with no ⏸', async () => {
    const view = await map([sent(A, 1000, Q1, ASK, false), recv(B, 2000, Q1, ANS), sent(B, 3000, N1, ANS, false), recv(A, 4000, N1, ASK)])
    expect(view.edges.map(e => [e.from, e.to, e.sentAt, e.answeredAt ?? null, e.undelivered, e.inferred])).toEqual([['main', 'answerer', 1000, 4000, false, false]])
  })

  test('map all reports the unlinked count; the plain map does not', async () => {
    const entries = [sent(A, 1000, 'short one', ASK), recv(B, 2000, 'short one', ANS)]
    // Both entries stay out of every bundle: the send is under the 20-character link minimum.
    expect((await map(entries, A, true)).unlinked).toBe(2)
    expect((await map(entries, A, false)).unlinked).toBe(undefined)
  })
})
