// Text matchers for the shown words (src/i18n.ts), so a test checks the wiring in the language it runs in.

/** A RegExp that finds `s` as written. */
export const lit = (s: string): RegExp => new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))

/** A RegExp for a text built with a number: `sample` is the text built with 987654, which stands for any count. */
export const withCount = (sample: string): RegExp => new RegExp(`^${sample.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('987654', '\\d+')}$`)
