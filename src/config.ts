// Constants. ACCEPT_SDK_ORIGIN stays false in this repository (DESIGN.md §③ "명령 출처", §7 condition 1):
// only tests/eval/run.mjs flips it, in a temporary copy of the repository.
export const ACCEPT_SDK_ORIGIN = false

/** Claude Code versions the gates were run on (DESIGN.md §③ "시험한 엔진 버전"). */
export const VERIFIED_VERSIONS: readonly string[] = ['2.1.318', '2.1.325']
/**
 * The oldest release /debrief run starts on without "anyway" (the first verified one). A later release not in
 * VERIFIED_VERSIONS runs too, with a note on the first review it starts in a session (DESIGN.md §③).
 */
export const MIN_VERSION = '2.1.318'

export const PLUGIN = 'agent-debrief'
export const BRIEF_PANE = 'debrief-brief'
export const MAP_PANE = 'debrief-map'
export const SHOWN_TTL_MS = 10 * 60_000
