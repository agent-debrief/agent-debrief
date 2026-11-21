// Text matchers for the shown words (src/i18n.ts), so a test checks the wiring in the language it runs in.

/** A RegExp that finds `s` as written. */
export const lit = (s: string): RegExp => new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))

/**
 * Terminal cells a line takes: two for Hangul, CJK and full-width forms and for emoji drawn as pictures
 * (✅ ❓ ❌ 👉), one for the rest (▶ ✗ · … ─ “ ” are one cell). A test's measure, not the engine's.
 */
export function cells(s: string): number {
  let n = 0
  for (const ch of s) {
    const c = ch.codePointAt(0) ?? 0
    if (c === 0xfe0f || c === 0x200d) continue
    const wide =
      (c >= 0x1100 && c <= 0x115f) ||
      (c >= 0x2e80 && c <= 0xa4cf) ||
      (c >= 0xac00 && c <= 0xd7a3) ||
      (c >= 0xf900 && c <= 0xfaff) ||
      (c >= 0xfe30 && c <= 0xfe4f) ||
      (c >= 0xff00 && c <= 0xff60) ||
      (c >= 0xffe0 && c <= 0xffe6) ||
      (c >= 0xa960 && c <= 0xa97f) ||
      (c >= 0xd7b0 && c <= 0xd7ff) ||
      (c >= 0x20000 && c <= 0x3fffd) ||
      (c >= 0x17000 && c <= 0x18aff) ||
      (c >= 0x1b000 && c <= 0x1b2ff) ||
      (c >= 0xfe10 && c <= 0xfe19) ||
      /\p{Emoji_Presentation}/u.test(ch)
    n += wide ? 2 : 1
  }
  return n
}

/** A RegExp for a text built with a number: `sample` is the text built with 987654, which stands for any count. */
export const withCount = (sample: string): RegExp => new RegExp(`^${sample.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('987654', '\\d+')}$`)
