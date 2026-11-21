// What the panes call a session and an exchange (DESIGN.md §④ "세션 구별", "부탁 한 줄"): a session's message
// name (the one ListAgents lists and SendMessage takes), and the first request of an exchange on one line.
// Both come from the ledger, which any session can write: they are shown as words, never trusted.
import { type Bundle, type Link, envelopeFromName } from '../ledger/bundle'
import { cleanChars } from '../ledger/text'

const NAME_MAX = 40
const REQUEST_MAX = 200
/**
 * Characters drawn as nothing or that change how others draw: every format character (bidi marks, word joiners,
 * tag characters, ...), every default-ignorable one (variation selectors, Hangul fillers, ...) and the blank
 * Braille pattern U+2800 (drawn as an empty cell). Without them a forged name could look the same as another
 * session's name, and a forged request could indent itself like a plugin line. Look-alike letters (Cyrillic а,
 * O and 0) are not caught: SECURITY.md.
 */
const INVISIBLE = /[\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/gu
/** A `to` or `from-name` that is not a session's message name: an address, a role word, broadcast, an id. */
const NOT_A_NAME = /[:/\\]|^main$|^\*$|^(?=.*\d)[a-z0-9]{12,}$|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/**
 * The characters a name may hold: letters and digits of any script, each with its own combining marks (Devanagari and
 * Thai vowel signs, a decomposed accent; a mark only after a letter or digit), and space, `.`, `_`, `-`, `'`, `+`, `@`,
 * the Tibetan syllable mark `་` and the Japanese middle dot `・` between them. Message names are folder names with a
 * suffix (`web-client-4b`); anything else (the panes' marks, brackets, colons, emoji, private-use and unassigned code
 * points) could read as the pane's own lines or draw as nothing.
 */
const NAME_CHARS = /^[\p{L}\p{N}][\p{Mn}\p{Mc}]*(?:[ ._'+@\u0F0B\u30FB-]*[\p{L}\p{N}][\p{Mn}\p{Mc}]*)*$/u
/** Five or more combining marks in a row stack into a smear (Myanmar and Tibetan words use up to four): not a name. */
const STACKED = /[\p{Mn}\p{Mc}]{5,}/u
/**
 * A name made of those characters that would still read as the pane's own words: one that starts like "this
 * session", a time line ("answered 13:30"), a group head ("to review 2") or another fixed line of the panes, in
 * either language.
 */
const PANE_WORDS = /^this session|^이 ?세션|^(asked|answered|reviewed|started|부탁|답|검토|시작) \p{Nd}|^(no answer yet|아직 답 없음)|not delivered|전달 안 됨|matched by time only|시각으로만 짝지음|^(to review|검토할 답|reviewing|검토 중|reviewed|검토 끝|won.t start|시작하지 않는 답|results|결과)( \p{Nd}+)?$/iu

/**
 * One visible line: composed (NFC, so a decomposed accent from a macOS folder name is one letter), control, format and
 * invisible characters gone, runs of space as one, trimmed.
 */
function visible(s: unknown): string | null {
  if (typeof s !== 'string') return null
  // Composed again after the removals: an invisible character between a letter and its accent would otherwise leave
  // a decomposed form that draws like another name but is another string.
  const v = cleanChars(s).replace(INVISIBLE, '').normalize('NFC').replace(/\s+/g, ' ').trim()
  return v || null
}

/** A name the panes can draw as one: its characters, not an address or id, not the panes' own words. */
const isName = (v: string) => NAME_CHARS.test(v) && !STACKED.test(v) && !NOT_A_NAME.test(v) && !PANE_WORDS.test(v)

/** At most `max` characters, trimmed again (a cut can end on a space). */
const upTo = (s: string, max: number) => Array.from(s).slice(0, max).join('').trim()
/** A name cut to 40 characters, without the joining marks a cut can leave at its end (`web-client-`). */
const cutName = (s: string) => upTo(s, NAME_MAX).replace(/[ ._'+@\u0F0B\u30FB-]+$/u, '')

/**
 * A session's message name from a `to` or a `from-name`: checked whole (an address can hide its `:` past the cut),
 * cut to 40 characters, and checked again (a cut can end on what reads as a pane word, or leave a lone mark).
 */
export function asName(s: unknown): string | null {
  const v = visible(s)
  if (!v || !isName(v)) return null
  const cut = cutName(v)
  return cut && isName(cut) ? cut : null
}

/** A session's message name and when the ledger last showed it (ms). */
export type Named = { name: string; at: number }

/**
 * Each session's message name, by session id, from the delivery links:
 *  1. the `from-name` the engine wrote in the envelope head of a received entry names the session that sent it
 *     (the newest such entry wins: a session can be renamed);
 *  2. else the `to` a session used to send to it.
 * Neither is used when it is an address, `main`, `*`, an id, or reads as the pane's own words (NOT_A_NAME,
 * PANE_WORDS).
 */
export function sessionNames(links: readonly Link[]): Map<string, Named> {
  const heard = new Map<string, Named>()
  const called = new Map<string, Named>()
  for (const { s, r } of links) {
    const from = asName(envelopeFromName(r.text))
    const had = heard.get(s.session)
    if (from && (!had || had.at <= r.at)) heard.set(s.session, { name: from, at: r.at })
    const to = asName(s.toName)
    const was = called.get(r.session)
    if (to && (!was || was.at <= s.at)) called.set(r.session, { name: to, at: s.at })
  }
  const out = new Map<string, Named>(called)
  for (const [id, v] of heard) out.set(id, v)
  return out
}

/**
 * The name to draw for a session, or undefined when it has none (the pane then draws folder and tag). When several
 * session ids carry one name (most often one window before and after /clear), the one the ledger showed last keeps
 * the bare name and the others get the first characters of their id after it.
 */
export function namer(names: ReadonlyMap<string, Named>, tagOf: (session: string) => string): (session: string) => string | undefined {
  const newest = new Map<string, { id: string; at: number }>()
  const owners = new Map<string, number>()
  for (const [id, v] of names) {
    owners.set(v.name, (owners.get(v.name) ?? 0) + 1)
    const n = newest.get(v.name)
    if (!n || n.at < v.at || (n.at === v.at && n.id < id)) newest.set(v.name, { id, at: v.at })
  }
  return session => {
    const v = names.get(session)
    if (v === undefined) return undefined
    return (owners.get(v.name) ?? 0) > 1 && newest.get(v.name)?.id !== session ? `${v.name} #${tagOf(session)}` : v.name
  }
}

/**
 * The exchange's first request on one line (at most 200 characters), and how many more it holds. The first request
 * is the one the bundle is keyed by (its first by receive time, src/ledger/bundle.ts), so the line, the asked time
 * and the key agree. Forged ledger entries can still become that request (SECURITY.md "Known limits").
 */
export function requestOf(b: Bundle): { request?: string; moreRequests?: number } {
  const v = visible(b.requests[0]?.s.text)
  const request = v ? upTo(v, REQUEST_MAX) : ''
  if (!request) return {}
  return b.requests.length > 1 ? { request, moreRequests: b.requests.length - 1 } : { request }
}
