// DESIGN.md §7 conditions 5 (redaction), 6 (bundles), 13 (retention). Synthetic data only.
// Key-shaped test strings are joined from pieces at run time so no secret scanner flags this file.
import { describe, expect, test } from 'claude-code/testing'

import { bundleTexts, computeBundles, envelopeBody, type Msg } from '../src/ledger/bundle'
import { CAPS, DAY, isLive, msgKey, msgKeyTime, parseMsg, parseRev } from '../src/ledger/entries'
import { prune } from '../src/ledger/prune'
import { resetWarned, retry, warnOnce } from '../src/ledger/store'
import { MASK, cleanChars, normalize, pathField } from '../src/ledger/text'
import { fakeEngine } from './fixtures/fake-engine'

const j = (...parts: string[]) => parts.join('')
const rep = (c: string, n: number) => c.repeat(n)

describe('condition 5: redaction', () => {
  const shapes: string[] = [
    j('sk-', 'ant-', rep('a', 24)),
    j('sk-', rep('a', 24)),
    j('gh', 'o_', rep('A', 36)),
    j('gh', 'u_', rep('A', 36)),
    j('gh', 'r_', rep('A', 36)),
    j('xo', 'xa-', rep('1', 12)),
    j('xo', 'xp-', rep('1', 12)),
    j('xo', 'xr-', rep('1', 12)),
    j('rk', '_test_', rep('e', 20)),
    j('gh', 'p_', rep('A', 36)),
    j('github', '_pat_', rep('b', 22)),
    j('AK', 'IA', rep('Q', 16)),
    j('xo', 'xb-', rep('1', 12)),
    j('Bear', 'er ', rep('t', 24)),
    j('gh', 's_', rep('C', 36)),
    j('gl', 'pat-', rep('d', 20)),
    j('sk', '_live_', rep('e', 20)),
    j('AI', 'za', rep('f', 35)),
    j('h', 'f_', rep('g', 30)),
    j('np', 'm_', rep('h', 36)),
    j('xa', 'pp-', rep('i', 20)),
    j('AS', 'IA', rep('R', 16)),
    j('ey', 'J', rep('j', 12), '.ey', 'J', rep('k', 12), '.', rep('l', 12)),
  ]
  for (const shape of shapes) {
    test(`masks ${shape.slice(0, 6)}…`, () => {
      const out = normalize(`before ${shape} after`, 1200).text
      expect(out.includes(shape)).toBe(false)
      // No tail of the key survives either (masking only a prefix would leave one).
      expect(out.includes(shape.slice(-8))).toBe(false)
      expect(out).toBe(`before ${MASK} after`)
    })
  }

  for (const at of [1189, 1190]) {
    test(`a PEM key that starts at ${at} and is cut leaves nothing behind`, () => {
      const pem = j('-----BEGIN ', 'RSA PRIVATE', ' KEY-----', rep('Z', 400))
      const out = normalize(rep('x', at - 1) + ' ' + pem, 1200).text
      expect(out.includes('-----BEG')).toBe(false)
      expect(out.includes('ZZZ')).toBe(false)
      expect(out.endsWith(MASK)).toBe(true)
    })
  }

  test('only the password of a connection string is masked', () => {
    const out = normalize(j('postgres', '://u:', 'hunter22', '@h/db'), 1200).text
    expect(out).toBe(`postgres://u:${MASK}@h/db`)
  })

  test('named values: only the value is masked, any case', () => {
    expect(normalize(j('API', '_KEY=', 'abcdefgh1234'), 200).text).toBe(`API_KEY=${MASK}`)
    expect(normalize(j('Pass', 'word: ', 'Abcdefgh99'), 200).text).toBe(`Password: ${MASK}`)
    expect(normalize(j('{"pass', 'word": "', 'qwertyuiop', '"}'), 200).text).toBe(`{"password": "${MASK}"}`)
  })

  test('a key across the pre-cut edge after 9350 spaces leaves no piece', () => {
    // Collapsed, the PEM block is long enough that the key straddles the pre-cut (1200 + 8192);
    // masking the PEM then shrinks the text, which must not pull a key fragment into the kept part.
    const key = j('gh', 'p_', rep('W', 40))
    const pem = j('-----BEGIN ', 'RSA PRIVATE', ' KEY-----', rep('Z', 9292), '-----END ', 'RSA PRIVATE', ' KEY-----')
    const raw = pem + rep(' ', 9350) + key
    const out = normalize(raw, 1200)
    expect(out.text.includes('WWWW')).toBe(false)
    expect(out.text.includes('ghp_')).toBe(false)
    expect(out.truncated).toBe(true)
  })

  test('a long named secret value is masked whole', () => {
    const raw = rep('y ', 20) + j('secret', '_dump=', rep('Q', 9400))
    const out = normalize(raw, 1200).text
    expect(out.includes('QQQQ')).toBe(false)
  })

  const slowInputs: [string, string][] = [
    ['a long word', rep('a', 12000)],
    ['a long run that the pre-cut drops', rep('a', 12100) + ' b' + rep(' c', 100)],
    ['one long secret-named word', rep('token', 2400)],
    ['many JWT-like starts', rep('eyJ-', 3000)],
    ['many connection-string starts', rep('a://b:', 2000)],
  ]
  for (const [name, input] of slowInputs) {
    test(`${name} does not make redaction slow`, () => {
      const t0 = Date.now()
      normalize(input, 4000)
      normalize(input, 1200)
      expect(Date.now() - t0 < 1000).toBe(true)
    })
  }

  test('a connection string with a long scheme word is still masked', () => {
    const out = normalize(rep('p', 33) + j('://u:', 'hunter22', '@h/db'), 1200).text
    expect(out.includes('hunter22')).toBe(false)
  })

  test('no false positives', () => {
    for (const s of ['0123456789abcdef0123456789abcdef01234567', 'src/a/b/c.ts', 'task-runner', 'disk-usage', 'Bearer']) {
      expect(normalize(s, 200).text).toBe(s)
    }
  })

  test('control characters and lone surrogates are cleaned', () => {
    expect(cleanChars('a\u0001b\u202Ec\u200Bd\uD800e')).toBe('a bcd\uFFFDe')
  })

  test('a path field with a key shape or a control character is null', () => {
    expect(pathField(j('C:\\work\\', 'gh', 'p_', rep('A', 36)))).toBe(null)
    expect(pathField('C:\\work\\a\u0001b')).toBe(null)
    expect(pathField('C:\\work\\proj')).toBe('C:\\work\\proj')
    expect(pathField('x'.repeat(501))).toBe(null)
  })

  test('cutting never leaves half a surrogate pair', () => {
    const out = normalize(rep('a', 1199) + '\u{1F600}', 1200)
    expect(out.text).toBe(rep('a', 1199))
    expect(out.truncated).toBe(true)
  })
})

// ---- bundles ----
const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const C = '33333333-3333-4333-8333-333333333333'
let seq = 0
const sent = (session: string, at: number, text: string, cwd: string | null = '/w/' + session.slice(0, 1)): Msg => ({
  key: `msg:${session}:${at}-s${String(seq++).padStart(5, '0')}`,
  id: `s${seq}`,
  at,
  kind: 'sent',
  session,
  cwd,
  text: normalize(text, 1200).text,
  truncated: normalize(text, 1200).truncated,
})
const recv = (session: string, at: number, text: string): Msg => {
  const n = normalize(`<cross-session-message from="x" from-name="peer" from-mode="m">\n${text}\n</cross-session-message>`, 2000)
  return { key: `msg:${session}:${at}-r${String(seq++).padStart(5, '0')}`, id: `r${seq}`, at, kind: 'received', session, cwd: '/w', ...n }
}
const R1 = 'Please check the login handler returns 429 on failure.'
const R2 = 'Also confirm the docs mention the rate limit window.'
const N1 = 'Done: src/auth.ts returns 429 after five failures.'
const N2 = 'Docs updated in docs/limits.md with the window.'

describe('condition 6: bundles', () => {
  test('(a) one request and one answer make one bundle', () => {
    const m = [sent(A, 1, R1), recv(B, 2, R1), sent(B, 3, N1), recv(A, 4, N1)]
    const { bundles } = computeBundles(m, A)
    expect(bundles.length).toBe(1)
    expect(bundles[0]?.answers.length).toBe(1)
  })
  test('(b) two requests then two answers make one bundle', () => {
    const m = [sent(A, 1, R1), recv(B, 2, R1), sent(A, 3, R2), recv(B, 4, R2), sent(B, 5, N1), recv(A, 6, N1), sent(B, 7, N2), recv(A, 8, N2)]
    const { bundles } = computeBundles(m, A)
    expect(bundles.length).toBe(1)
    expect(bundles[0]?.requests.length).toBe(2)
    expect(bundles[0]?.answers.length).toBe(2)
  })
  test('(c) alternating requests and answers make two bundles, each paired', () => {
    const m = [sent(A, 1, R1), recv(B, 2, R1), sent(B, 3, N1), recv(A, 4, N1), sent(A, 5, R2), recv(B, 6, R2), sent(B, 7, N2), recv(A, 8, N2)]
    const bs = computeBundles(m, A).bundles
    expect(bs.length).toBe(2)
    expect(bs.map(b => [b.requests.map(l => l.s.text), b.answers.map(a => a.s?.text)])).toEqual([
      [[normalize(R1, 1200).text], [normalize(N1, 1200).text]],
      [[normalize(R2, 1200).text], [normalize(N2, 1200).text]],
    ])
  })
  test('a short linked reply is unlinked, not an inferred answer', () => {
    const m = [sent(A, 1, R1), recv(B, 2, R1), sent(B, 3, '작업 시작합니다'), recv(A, 4, '작업 시작합니다')]
    const out = computeBundles(m, A)
    expect(out.bundles[0]?.answers.length).toBe(0)
    expect(out.bundles[0]?.inferred).toBe(false)
  })
  test('(d) a progress note and the real answer are both answers', () => {
    const m = [sent(A, 1, R1), recv(B, 2, R1), sent(B, 3, 'Starting work on this now, please wait.'), recv(A, 4, 'Starting work on this now, please wait.'), sent(B, 5, N1), recv(A, 6, N1)]
    expect(computeBundles(m, A).bundles[0]?.answers.length).toBe(2)
  })
  test('(e) B→A with no request is a peer request, even when A never asked B', () => {
    const m = [sent(B, 1, N1), recv(A, 2, N1)]
    const out = computeBundles(m, A)
    expect(out.bundles.length).toBe(0)
    expect(out.peerRequests.length).toBe(1)
    expect(out.unlinked.length).toBe(0)
  })
  test('(f) a sent text under 20 characters is not linked', () => {
    const m = [sent(A, 1, 'short one'), recv(B, 2, 'short one')]
    expect(computeBundles(m, A).links.length).toBe(0)
  })
  test('(g) the same text sent twice links to two received entries', () => {
    const m = [sent(A, 1, R1), recv(B, 2, R1), sent(A, 3, R1), recv(B, 4, R1)]
    const links = computeBundles(m, A).links
    expect(links.length).toBe(2)
    expect(links[0]?.r.key === links[1]?.r.key).toBe(false)
  })
  describe('(g2) sends the engine reported as not delivered link last', () => {
    const fail = (m: Msg): Msg => ({ ...m, delivery: { isDelivered: false, reason: 'not running' } })
    test('sent again after a failure: the delivered send takes the received entry, the failed one stays unlinked', () => {
      const failed = fail(sent(A, 1, R1))
      const again = sent(A, 3, R1)
      const r = computeBundles([failed, again, recv(B, 4, R1), recv(A, 6, N1)], A)
      expect(r.links.map(l => l.s.key)).toEqual([again.key])
      expect(r.bundles[0]?.bundleKey.endsWith(again.key)).toBe(true)
      expect(r.unlinked.map(m => m.key)).toEqual([failed.key])
    })
    test('reported not delivered but it arrived (nothing else claims the received entry): it links', () => {
      const failed = fail(sent(A, 1, R1))
      expect(computeBundles([failed, recv(B, 2, R1)], A).links.map(l => l.s.key)).toEqual([failed.key])
      // The answer side: B's answer reported not delivered but received by A is B's answer, not "출처 모름".
      const r = computeBundles([sent(A, 1, R1), recv(B, 2, R1), fail(sent(B, 3, N1)), recv(A, 4, N1)], A)
      expect(r.bundles.length).toBe(1)
      expect(r.bundles[0]?.answers.length).toBe(1)
      expect(r.bundles[0]?.inferred).toBe(false)
    })
    test('a truncated failed send sent again: the resend links through the prefix match', () => {
      const long = 'abc '.repeat(400)
      const failed = fail(sent(A, 1, long))
      const again = sent(A, 3, long)
      expect(failed.truncated).toBe(true)
      expect(computeBundles([failed, again, recv(B, 4, long)], A).links.map(l => l.s.key)).toEqual([again.key])
    })
    test('a failed send followed by a different text: the other text links, the failed one stays unlinked', () => {
      const failed = fail(sent(A, 1, R1))
      const other = sent(A, 3, R2)
      const r = computeBundles([failed, other, recv(B, 4, R2)], A)
      expect(r.links.map(l => l.s.key)).toEqual([other.key])
      expect(r.unlinked.map(m => m.key)).toEqual([failed.key])
    })
    test('the failed send arrived at a third session before the resend: each send keeps its own received entry', () => {
      const failed = fail(sent(A, 1, R1))
      const again = sent(A, 3, R1)
      const toC = recv(C, 2, R1)
      const toB = recv(B, 4, R1)
      const links = computeBundles([failed, again, toC, toB], A).links
      expect(links.map(l => [l.s.key, l.r.key])).toEqual([
        [failed.key, toC.key],
        [again.key, toB.key],
      ])
    })
    test('sends with no delivery result (older entries) and delivered sends link as before', () => {
      const ok: Msg = { ...sent(A, 7, R2), delivery: { isDelivered: true } }
      expect(computeBundles([sent(A, 1, R1), recv(B, 2, R1), ok, recv(B, 8, R2)], A).links.length).toBe(2)
    })
  })
  test('(h) an answer with no sent entry joins the only open interval, not two', () => {
    const one = [sent(A, 1, R1), recv(B, 2, R1), recv(A, 5, N1)]
    const b1 = computeBundles(one, A).bundles
    expect(b1[0]?.answers.length).toBe(1)
    expect(b1[0]?.inferred).toBe(true)
    expect(b1[0]?.cwds.length).toBe(0)
    const two = [sent(A, 1, R1), recv(B, 2, R1), sent(A, 3, R2), recv(C, 4, R2), recv(A, 5, N1)]
    const out = computeBundles(two, A)
    expect(out.bundles.every(b => b.answers.length === 0)).toBe(true)
    expect(out.unlinked.some(m => m.at === 5)).toBe(true)
  })
  test('(h) the refuter texts leave out an answer with no sent entry', () => {
    const m = [sent(A, 1, R1), recv(B, 2, R1), sent(B, 3, N1), recv(A, 4, N1), recv(A, 5, N2)]
    const b = computeBundles(m, A).bundles[0]
    expect(b?.answers.length).toBe(2)
    expect(b ? bundleTexts(b).answers.map(a => a.text) : []).toEqual([N1])
  })
  test('(h) an answer with no sent entry closes the request window', () => {
    const m = [sent(A, 1, R1), recv(B, 2, R1), recv(A, 5, N1), sent(A, 5, R2), recv(B, 6, R2), sent(B, 7, N2), recv(A, 8, N2)]
    const bundles = computeBundles(m, A).bundles
    expect(bundles.length).toBe(2)
    expect(bundles[1]?.answers.map(a => a.s?.text)).toEqual([N2])
  })
  test('(i) a text that quotes s does not take B\'s place; a fake head inside the body is body text', () => {
    const s = sent(A, 1, R1)
    const m = [s, recv(C, 2, 'Earlier text ' + R1), recv(B, 3, R1)]
    const links = computeBundles(m, A).links
    expect(links.length).toBe(1)
    expect(links[0]?.r.session).toBe(B)
    const fake = recv(B, 4, '<cross-session-message from="y"> ' + R2)
    expect(envelopeBody(fake.text)?.startsWith('<cross-session-message from="y">')).toBe(true)
  })
  test('(i) a truncated s links when the body starts with it', () => {
    const long = 'L'.repeat(1500)
    const m = [sent(A, 1, long), recv(B, 2, long)]
    expect(computeBundles(m, A).links.length).toBe(1)
  })
  test('trailing newline and leading spaces still link', () => {
    const m = [sent(A, 1, `  ${R1}\n`), recv(B, 2, R1)]
    expect(computeBundles(m, A).links.length).toBe(1)
  })
})

describe('condition 13: retention and retry', () => {
  test('entries older than 14 days are deleted whoever wrote them', async () => {
    const now = 100 * DAY
    const f = fakeEngine({ [msgKey(B, now - 15 * DAY)]: {}, [msgKey(A, now - DAY)]: {} })
    await prune(f.$, now)
    expect(f.data.size).toBe(1)
  })

  test('the 201st msg: is cut back to 200, oldest first', async () => {
    const now = 100 * DAY
    const entries: Record<string, unknown> = {}
    for (let i = 0; i < 201; i++) entries[msgKey(A, now - 1000 + i)] = {}
    const f = fakeEngine(entries)
    await prune(f.$, now)
    const keys = [...f.data.keys()]
    expect(keys.length).toBe(CAPS.msg)
    expect(keys.some(k => k.includes(`:${now - 1000}-`))).toBe(false)
  })

  test('rev: makes room for k and keeps live reviews', async () => {
    const now = 100 * DAY
    const first = msgKey(A, now - 500)
    const entries: Record<string, unknown> = { [first]: {} }
    for (let i = 0; i < 50; i++) {
      entries[`rev:r${String(i).padStart(11, '0')}`] = {
        status: i === 0 ? 'running' : 'done',
        startedAt: now - 60_000 + i,
        bundleKey: `${A}|${B}|${first}`,
      }
    }
    const f = fakeEngine(entries)
    const out = await prune(f.$, now, 5)
    const revs = [...f.data.keys()].filter(k => k.startsWith('rev:'))
    expect(revs.length).toBe(45)
    expect(revs.includes('rev:r00000000000')).toBe(true)
    // The oldest finished ones went: r1 … r5.
    for (let i = 1; i <= 5; i++) expect(revs.includes(`rev:r${String(i).padStart(11, '0')}`)).toBe(false)
    expect(revs.includes('rev:r00000000006')).toBe(true)
    expect(out.revRoom).toBe(5)
  })

  test('only live reviews left: room is what is free', async () => {
    const now = 100 * DAY
    const first = msgKey(A, now - 500)
    const entries: Record<string, unknown> = { [first]: {} }
    for (let i = 0; i < 48; i++) entries[`rev:r${String(i).padStart(11, '0')}`] = { status: 'running', startedAt: now - 1000, bundleKey: `${A}|${B}|${first}` }
    const f = fakeEngine(entries)
    expect((await prune(f.$, now, 5)).revRoom).toBe(2)
  })

  test('a forged running rev: with a future start is not live and is pruned', async () => {
    const now = 100 * DAY
    const first = msgKey(A, now - 500)
    const f = fakeEngine({ [first]: {}, 'rev:ffffffffffff': { status: 'running', startedAt: 1e15, bundleKey: `${A}|${B}|${first}` } })
    expect(isLive({ status: 'running', startedAt: 1e15 }, now)).toBe(false)
    await prune(f.$, now)
    expect(f.data.has('rev:ffffffffffff')).toBe(false)
  })

  test('stored fields hold no control character or lone surrogate after cleanup', () => {
    const nasty = ('가"\\\u0001\u007F\uD800\uDC00x\uDFFF\u{1F600}').repeat(500)
    const fields = [normalize(nasty, 2000).text, normalize(nasty, 1200).text, normalize(nasty, 100).text, normalize(nasty, 64).text]
    for (const f of fields) {
      expect(/[\u0000-\u001F\u007F]/.test(f)).toBe(false)
      expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(f)).toBe(false)
    }
  })

  test('the worst-case ledger (every field at its cap, 3-byte characters) is under 4 MiB', () => {
    const w = (n: number) => '가'.repeat(n)
    const db: Record<string, unknown> = {}
    for (let i = 0; i < 201; i++) {
      db[`msg:${w(100)}:${i}-abcdef`] = {
        id: 'x'.repeat(12), at: i, kind: 'received', session: w(100), cwd: w(500),
        toName: w(100), text: w(2000), truncated: true, delivery: { isDelivered: false, reason: w(200) }, reviewId: 'r'.repeat(12),
      }
    }
    for (let i = 0; i < 50; i++) {
      db[`rev:${String(i).padStart(12, '0')}`] = {
        status: 'done', session: w(100), target: w(500), bundleKey: w(330), fingerprint: 'f'.repeat(64),
        agentId: 'a'.repeat(64), startedAt: i, finishedAt: i, calls: 80, failure: w(60),
        verdicts: Array.from({ length: 8 }, (_, n) => ({ n, claim: w(120), verdict: 'needs-check', evidence: w(160), reason: w(120) })),
        denied: { count: 999, reasons: Array.from({ length: 20 }, () => '결과 많음') },
      }
    }
    for (let i = 0; i < 1000; i++) db[`ref:${String(i).padStart(64, 'a')}`] = { at: i, session: A, name: w(64) }
    expect(new TextEncoder().encode(JSON.stringify(db)).length < 4 * 1024 * 1024).toBe(true)
  })

  test('fields read back from the ledger are cleaned; unknown denial words are dropped', () => {
    const m = parseMsg('msg:ab:1-abcdef', { kind: 'sent', at: 1, session: 'a\u202Eb', text: 'x\u0001y', toName: 'n\u200Bm', cwd: 'C:/a\u0001' })
    expect(m?.session).toBe('ab')
    expect(m?.text).toBe('x y')
    expect(m?.toName).toBe('nm')
    expect(m?.cwd).toBe(null)
    const r = parseRev({ status: 'done', startedAt: 1, bundleKey: 'k', denied: { count: 2, reasons: ['폴더 밖', 'C:/x/.env'] } })
    expect(r?.denied?.reasons).toEqual(['폴더 밖'])
  })

  test('an entry naming another session than its key, or a short text marked cut, is not believed', () => {
    expect(parseMsg('msg:x:1-abcdef', { kind: 'sent', at: 1, session: 'y', text: 'hello' })).toBe(null)
    expect(parseMsg('msg:x:1-abcdef', { kind: 'sent', at: 1, session: 'x', text: 'short', truncated: true })?.truncated).toBe(false)
    expect(parseMsg('msg:x:1-abcdef', { kind: 'sent', at: 1, session: 'x', text: 'z'.repeat(1201) })).toBe(null)
    expect(parseMsg('msg:x:1-abcdef', { kind: 'sent', at: 1, session: 'x', text: 'ok', cwd: '' })?.cwd).toBe(null)
  })

  test('a fractional clock still gives a key whose time reads back', () => {
    expect(msgKeyTime(msgKey(A, 1234.56))).toBe(1234)
  })

  test('future-stamped keys do not push real ones out of the 200', async () => {
    const now = 100 * DAY
    const entries: Record<string, unknown> = {}
    for (let i = 0; i < 200; i++) entries[msgKey(A, now - 1000 + i)] = {}
    for (let i = 0; i < 200; i++) entries[msgKey(B, now + 365 * DAY + i)] = {}
    const f = fakeEngine(entries)
    await prune(f.$, now)
    expect(f.data.size).toBe(200)
    expect([...f.data.keys()].every(k => k.includes(A))).toBe(true)
  })

  test('a rev: older than 14 days goes; stale running and starting go when over the cap; a live starting stays', async () => {
    const now = 100 * DAY
    const first = msgKey(A, now - 500)
    const bk = `${A}|${B}|${first}`
    const entries: Record<string, unknown> = { [first]: {}, 'rev:old000000000': { status: 'done', startedAt: now - 15 * DAY, bundleKey: bk } }
    entries['rev:stalerunning'] = { status: 'running', startedAt: now - 31 * 60_000, bundleKey: bk }
    entries['rev:stalestartin'] = { status: 'starting', startedAt: now - 3 * 60_000, bundleKey: bk }
    entries['rev:livestarting'] = { status: 'starting', startedAt: now - 60_000, bundleKey: bk }
    for (let i = 0; i < 48; i++) entries[`rev:d${String(i).padStart(11, '0')}`] = { status: 'done', startedAt: now - 10 * 60_000 + i, bundleKey: bk }
    const f = fakeEngine(entries)
    await prune(f.$, now)
    expect(f.data.has('rev:old000000000')).toBe(false)
    expect(f.data.has('rev:stalerunning')).toBe(false)
    expect(f.data.has('rev:livestarting')).toBe(true)
    expect([...f.data.keys()].filter(k => k.startsWith('rev:')).length).toBe(50)
  })

  test('a rev: no msg: points to any more is deleted', async () => {
    const f = fakeEngine({ 'rev:aaaaaaaaaaaa': { status: 'done', startedAt: 10, bundleKey: `${A}|${B}|msg:${A}:1-abcdef` } })
    await prune(f.$, 20)
    expect(f.data.size).toBe(0)
  })

  test('ref: keeps the newest 1000 and ignores 14 days', async () => {
    const entries: Record<string, unknown> = {}
    for (let i = 0; i < 1001; i++) entries[`ref:a${String(i).padStart(11, '0')}`] = { at: i, session: A }
    const f = fakeEngine(entries)
    await prune(f.$, 100 * DAY)
    expect(f.data.size).toBe(1000)
    expect(f.data.has('ref:a00000000000')).toBe(false)
  })

  test('three refusals then success: one write, no warning', async () => {
    resetWarned()
    const f = fakeEngine()
    f.failNext('set', 3)
    await retry(f.$, () => f.$.store.set('k', 1))
    expect(f.data.get('k')).toBe(1)
    expect(f.sleeps).toEqual([20, 40, 80])
    expect(f.statuses.length).toBe(0)
  })

  test('one warning per session id, a new id warns again', async () => {
    resetWarned()
    const f = fakeEngine()
    let id = 'sess-1'
    ;(f.$ as unknown as { session: { id: () => Promise<string> } }).session = { id: async () => id }
    warnOnce(f.$, '보내기 기록')
    warnOnce(f.$, '받기 기록')
    await Promise.resolve()
    await Promise.resolve()
    expect(f.statuses.length).toBe(1)
    id = 'sess-2'
    warnOnce(f.$, '정리 실패')
    await Promise.resolve()
    await Promise.resolve()
    expect(f.statuses.length).toBe(2)
    id = 'sess-1'
    warnOnce(f.$, '전달 결과 기록')
    await Promise.resolve()
    await Promise.resolve()
    expect(f.statuses.length).toBe(2)
  })

  test('five refusals: rejected, one warning, then silent', async () => {
    resetWarned()
    const f = fakeEngine()
    f.failNext('set', 5)
    const out = await retry(f.$, () => f.$.store.set('k', 1)).then(
      () => 'ok',
      () => 'failed',
    )
    expect(out).toBe('failed')
    expect(f.sleeps).toEqual([20, 40, 80, 160])
    warnOnce(f.$, '검토자 id 기록')
    warnOnce(f.$, '기록부의 검토자 id 읽기')
    for (let i = 0; i < 5; i++) await Promise.resolve()
    expect(f.statuses.length).toBe(1)
    expect(f.data.has('k')).toBe(false)
  })
})
