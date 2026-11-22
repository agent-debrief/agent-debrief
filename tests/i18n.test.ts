// The shown language (src/i18n.ts, the `language` option): English by default, Korean with `ko`; stored codes
// are labelled where drawn, a session's own words never are. Synthetic data only.
import { describe, expect, test } from 'claude-code/testing'

import type { BriefView, MapView } from '../types'
import { briefLines, mapLines } from '../src/brief/render'
import { CODE_LABELS, MESSAGES, label, lang, setLang, t, tf } from '../src/i18n'
import type { GuardWord } from '../src/verify/guard'
import type { Reason, TargetRefusal } from '../src/verify/paths'
import { DENY_WORDS } from '../src/ledger/entries'
import { ME, ROOT, world } from './fixtures/world'

const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힣]/

/** Every member of each stored-code union: tsc fails here when a union gains a member this list misses. */
const REFUSALS: Record<TargetRefusal, true> = {
  '실제 경로 없음': true, '금지 이름': true, '드라이브 맨 위': true, '홈 폴더': true, '@ 있음': true, '이상한 글자': true,
  '홈들의 부모': true, '부탁한 쪽과 겹침': true, '폴더 모름': true, '폴더가 바뀜': true, '시스템 폴더': true, '링크 확인 실패': true,
}
const GUARD_WORDS: Record<GuardWord, true> = {
  도구: true, '입력 칸': true, 상한: true, 철자: true, '폴더 밖': true, '금지 이름': true, 링크: true, '너무 깊음': true, 패턴: true, '결과 많음': true, '검색 실패': true, '확인 실패': true,
}
const REASONS: Record<Reason, true> = { 철자: true, 네트워크: true, '상대 경로': true, '폴더 밖': true, '금지 이름': true, 링크: true, '이상한 글자': true }
/** Status, note and map words views.ts and command.ts store, and the verdict fields result.ts stores. */
const STORED = [
  '검토 끝', '검토 끝 (그 뒤 새 답 있음)', '검토 중', '검토 중…', '시간 지남 (실패)', '실패', '보여 준 뒤 바뀜', '자리 없음', '시작 실패', '(폴더 모름)',
  '근거 없음', '검토 결과 형식 오류', '보내기 기록', '전달 결과 기록', '정리 실패', '받기 기록', '기록부의 검토자 id 읽기', '검토자 id 기록',
]

/** Every text of a table with sample values filled in. */
function texts(table: (typeof MESSAGES)['en']): string[] {
  return Object.values(table).map(v => (typeof v === 'string' ? v : (v as (...a: unknown[]) => string)(3, 2, 1)))
}

const cmd = (args: string) => ({ command: 'debrief', args, origin: { kind: 'composer' }, presentation: {} }) as never

describe('language: the tables', () => {
  test('English and Korean have the same keys, the same kinds and the same number of values', () => {
    const en = MESSAGES.en as Record<string, unknown>
    const ko = MESSAGES.ko as Record<string, unknown>
    expect(Object.keys(ko).sort()).toEqual(Object.keys(en).sort())
    for (const k of Object.keys(en)) {
      expect(typeof ko[k]).toBe(typeof en[k])
      if (typeof en[k] === 'function') expect((ko[k] as () => void).length).toBe((en[k] as () => void).length)
    }
  })

  test('no English text or label holds Korean letters; every Korean text does', () => {
    for (const s of texts(MESSAGES.en)) expect(HANGUL.test(s)).toBe(false)
    for (const s of Object.values(CODE_LABELS)) expect(HANGUL.test(s)).toBe(false)
    for (const s of texts(MESSAGES.ko)) {
      // The usage line is command names only in both languages.
      if (s === MESSAGES.ko.usage) continue
      expect(HANGUL.test(s)).toBe(true)
    }
  })

  test('the ledger keeps exactly the guard words (a stored denied reason is never dropped or invented)', () => {
    expect([...DENY_WORDS].sort()).toEqual(Object.keys(GUARD_WORDS).sort())
  })

  test('every stored code has an English label; Korean shows the code as stored', () => {
    const codes = [...Object.keys(REFUSALS), ...Object.keys(GUARD_WORDS), ...Object.keys(REASONS), ...STORED]
    try {
      setLang('en')
      for (const c of codes) {
        expect(Object.hasOwn(CODE_LABELS, c)).toBe(true)
        expect(HANGUL.test(label(c))).toBe(false)
      }
      expect(label('지난 run: 자리 없음')).toBe('last run: over the limit')
      // Own keys only: an inherited name is not a code.
      for (const w of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) expect(label(w)).toBe(w)
      expect(label('(주장 #12)')).toBe('(claim #12)')
      setLang('ko')
      for (const c of codes) expect(label(c)).toBe(c)
      expect(label('지난 run: 자리 없음')).toBe('지난 run: 자리 없음')
    } finally {
      setLang('en')
    }
  })

  test('no text uses ⏸: Windows Terminal draws it two cells wide while the engine counts one, so it covers the next cell', () => {
    // Seen in a live session on 2026-11-21 (DESIGN.md round 33): "⏸ not delivered" showed as "⏸not delivered".
    const pause = String.fromCodePoint(0x23f8)
    // The codes themselves are what Korean shows (label() returns them unchanged), so they are checked too.
    for (const s of [...texts(MESSAGES.en), ...texts(MESSAGES.ko), ...Object.keys(CODE_LABELS), ...Object.values(CODE_LABELS)]) expect(s.includes(pause)).toBe(false)
  })

  test('only "ko" picks Korean; anything else is English', () => {
    try {
      for (const v of [undefined, '', 'KO', 'kr', 'en', 1, true, ['ko']]) {
        setLang(v)
        expect(lang()).toBe('en')
      }
      setLang('ko')
      expect(lang()).toBe('ko')
    } finally {
      setLang('en')
    }
  })
})

describe('language: the brief and the map', () => {
  const brief: BriefView = {
    at: 1,
    done: 1,
    running: 0,
    remaining: 1,
    rows: [{ peer: '(폴더 모름)', status: '검토 끝 (그 뒤 새 답 있음)', partial: false, overflow: false, confirmed: [{ session: 'svc', claim: '(주장 #0)', evidence: '근거 없음', reason: '검토 결과 형식 오류' }], needsCheck: [], dismissed: [] }],
    candidates: [{ bundleKey: 'k', peer: 'svc', target: '', refusal: '홈 폴더', note: '지난 run: 보여 준 뒤 바뀜', willRun: false }],
  }

  test('English: fixed words and stored codes are English; nothing Korean is left', () => {
    try {
      setLang('en')
      const out = briefLines(brief).lines.join('\n')
      expect(HANGUL.test(out)).toBe(false)
      expect(out.includes(' ✗ svc\n     home folder\n')).toBe(true)
      expect(out.includes('     (last run: changed after it was shown)')).toBe(true)
      expect(out.includes('(folder unknown)\n✅1 ❓0 ❌0')).toBe(true)
      expect(out.includes('reviewed, then a new answer')).toBe(true)
      expect(out.includes('    • “(claim #0)”\n      no evidence\n      review result in the wrong format\n')).toBe(true)
    } finally {
      setLang('en')
    }
  })

  test('Korean: the same brief in Korean', () => {
    try {
      setLang('ko')
      const out = briefLines(brief).lines.join('\n')
      expect(out.includes(' ✗ svc\n     홈 폴더\n')).toBe(true)
      expect(out.includes('     (지난 run: 보여 준 뒤 바뀜)')).toBe(true)
      expect(out.includes('    • “(주장 #0)”\n      근거 없음\n      검토 결과 형식 오류\n')).toBe(true)
    } finally {
      setLang('en')
    }
  })

  test('a session\'s own words are never labelled, even when they spell a code', () => {
    try {
      setLang('en')
      const words: BriefView = {
        ...brief,
        rows: [{ peer: '실패', status: '검토 끝', partial: false, overflow: false, confirmed: [{ session: '실패', claim: '검토 끝', evidence: 'src/a.ts:1', reason: '근거 없음 아님' }, { session: '실패', claim: 'x', evidence: 'src/a.ts:2', reason: '검토 결과 형식 오류' }], needsCheck: [], dismissed: [] }],
        candidates: [],
      }
      const out = briefLines(words).lines.join('\n')
      expect(out.includes('실패\n✅2 ❓0 ❌0')).toBe(true)
      expect(out.includes('• “검토 끝”\n      src/a.ts:1\n      근거 없음 아님\n')).toBe(true)
      // Only the format-error verdict (claim #0) is labelled: a refuter's reason that spells the code stays as written.
      expect(out.includes('• “x”\n      src/a.ts:2\n      검토 결과 형식 오류')).toBe(true)
    } finally {
      setLang('en')
    }
  })

  test('the map in English and in Korean', () => {
    const map: MapView = {
      at: 1,
      sessions: 2,
      edges: [
        { from: 'main', to: 'svc', sentAt: 0, answeredAt: 60_000, undelivered: false, inferred: true, old: true, review: '검토 중…' },
        { from: 'main', to: 'peer', sentAt: 0, undelivered: true, inferred: false, old: false },
      ],
      unlinked: 3,
    }
    try {
      setLang('en')
      const en = mapLines(map).join('\n')
      expect(HANGUL.test(en)).toBe(false)
      // sentAt 0 cannot be trusted: no time, the earlier-session mark alone on the asked line.
      expect(en.includes('main\n ──▶ svc\n     (earlier session)\n')).toBe(true)
      expect(en.includes('\n     matched by time only\n')).toBe(true)
      expect(en.includes('review: reviewing…')).toBe(true)
      expect(en.includes('✗ not delivered')).toBe(true)
      expect(en.includes('Records not linked: 3')).toBe(true)
      setLang('ko')
      const ko = mapLines(map).join('\n')
      expect(ko.includes('main\n ──▶ svc\n     (이전)\n')).toBe(true)
      expect(ko.includes('\n     시각으로만 짝지음\n')).toBe(true)
      expect(ko.includes('검토: 검토 중…')).toBe(true)
      expect(ko.includes('연결 안 된 기록 3개')).toBe(true)
    } finally {
      setLang('en')
    }
  })
})

describe('language: through the plugin', () => {
  const store = { [`msg:${ME}:10-aaaaaa`]: { kind: 'sent', at: 10, session: ME, cwd: ROOT, toName: 'x', text: 'a request nobody received yet', truncated: false } }
  const say = async ($: any, args: string) => ((await $.command.run(cmd(args))) as { text: string }).text

  test('with the language option "ko" the replies are Korean', { options: { language: 'ko' } }, async ($, on) => {
    world(on, { store })
    expect(await say($, '')).toBe('검토 끝 0개 · 검토 중 0개 · 검토할 답 0개. 브리핑은 agent-debrief 창에 있습니다')
    expect(await say($, 'map')).toBe('지도를 열었습니다. agent-debrief 창에 있습니다')
    expect(await say($, 'what')).toBe('사용법: /debrief [run|map|clean]')
  })

  test('by default (no option) the replies are English, also right after a Korean test', async ($, on) => {
    world(on, { store })
    expect(await say($, '')).toBe('Reviewed 0 · reviewing 0 · to review 0. The brief is in the agent-debrief panel')
    expect(await say($, 'map')).toBe('Map opened. It is in the agent-debrief panel')
    expect(t('mapOpened')).toBe('Map opened. It is in the agent-debrief panel')
    expect(t('usage')).toBe('Usage: /debrief [run|map|clean]')
  })
})
