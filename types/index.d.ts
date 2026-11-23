// The $.state contract of agent-debrief (DESIGN.md §③ "돌고 있는 검토의 정본").
// Every value here lives only for the session and is written by this plugin alone.

export type ReviewStatus = 'starting' | 'running' | 'done' | 'failed'

/** One review this session started. `target` passed the target-folder rules. */
export type Review = {
  target: string
  bundleKey: string
  agentId?: string
  status: ReviewStatus
  startedAt: number
  finishedAt?: number
  calls: number
  /** Paths the refuter read (Read realPath, names Grep returned), relative to the target, at most 1000. */
  readPaths: string[]
  /** Calls the guard refused: the count and the last 20 fixed reason words. */
  denied: { count: number; reasons: string[] }
}

/** After `clean all` a finished review keeps only these fields. */
export type FinishedReview = {
  agentId?: string
  status: ReviewStatus
  finishedAt?: number
}

export type RefuterId = { id: string; name?: string; ref?: string }

/** A peer message this session received and has not yet let through prompt.submit. */
export type InboundEntry = { n: number; text: string }

export type ShownItem = {
  bundleKey: string
  /** The real path of the target folder, as the pane showed it. */
  target: string
  /** SHA-256 of the request and answer texts the refuter would get. */
  fingerprint: string
  /** Time of the bundle's last answer, for the oldest-first order. */
  lastAnswerAt: number
}

export type ShownList = {
  id: string
  at: number
  items: ShownItem[]
}

export type BriefLine = {
  session: string
  claim: string
  evidence: string
  reason: string
}

export type BriefRow = {
  /** Display name of the answering session (last folder name). */
  peer: string
  status: string
  partial: boolean
  overflow: boolean
  confirmed: BriefLine[]
  needsCheck: BriefLine[]
  dismissed: BriefLine[]
  /** When the first request was sent and the last answer came (ms). Absent in values written before 2026-11-20. */
  askedAt?: number
  answeredAt?: number
  /** The first characters of the answering session's id, to tell two sessions in one folder apart. */
  sessionTag?: string
  /** The answering session's message name (ListAgents, SendMessage), with its tag when two share it. Absent before 2026-11-21 or when unknown. */
  sessionName?: string
  /** The exchange's first request on one line (at most 200 characters), and how many more it holds. */
  request?: string
  moreRequests?: number
  /** When the review finished. */
  reviewedAt?: number
  /** Its answer was matched by time only. */
  inferred?: boolean
}

export type CandidateRow = {
  bundleKey: string
  peer: string
  /** Real path, or the refusal reason when the bundle cannot start. */
  target: string
  refusal?: string
  /** 검토 중 · 시간 지남 (실패) · 실패 · 검토 끝 (그 뒤 새 답 있음) */
  note?: string
  willRun: boolean
  /** When the first request was sent and the last answer came (ms). Absent in values written before 2026-11-20. */
  askedAt?: number
  answeredAt?: number
  /** The first characters of the answering session's id, to tell two sessions in one folder apart. */
  sessionTag?: string
  /** The answering session's message name (ListAgents, SendMessage), with its tag when two share it. Absent before 2026-11-21 or when unknown. */
  sessionName?: string
  /** The exchange's first request on one line (at most 200 characters), and how many more it holds. */
  request?: string
  moreRequests?: number
  /** When a running review started. */
  startedAt?: number
  /** A review is running for it (drawn under "Reviewing", whatever its note says). */
  running?: boolean
  /** Its answer was matched by time only ("출처 모름", DESIGN.md §② 4). */
  inferred?: boolean
}

export type BriefView = {
  at: number
  done: number
  running: number
  remaining: number
  rows: BriefRow[]
  candidates: CandidateRow[]
  listId?: string
  /** Rows that cannot start (a refused folder). `remaining` counts the rows that can. Absent before 2026-11-20. */
  refused?: number
  /** Fixed words shown after `/debrief run`: started count and refusals. */
  runNote?: string
  /** That run started at least one review and none of its ▶ rows was refused, over the limit or failed to start: the line is drawn in the body colour, not as a warning. Absent before 2026-11-24 (drawn as a warning). */
  runNoteClear?: boolean
}

export type MapEdge = {
  from: string
  to: string
  sentAt: number
  answeredAt?: number
  undelivered: boolean
  inferred: boolean
  review?: string
  old: boolean
  /** The first characters of each session id; absent for a name that is not a session (an undelivered send's `to`). */
  fromTag?: string
  toTag?: string
  /** Each side's message name, as on brief rows; absent when unknown. */
  fromName?: string
  toName?: string
  /** The side that is this session (drawn as "this session"). */
  fromSelf?: boolean
  toSelf?: boolean
}

export type MapView = {
  at: number
  /** Every session in the ledger. Kept in the value, no longer drawn (2026-11-20: it meant little to a reader). */
  sessions: number
  edges: MapEdge[]
  unlinked?: number
  /** The first characters of this session's id, drawn once at the top. */
  selfTag?: string
  /** This session's message name, when another session's records name it. */
  selfName?: string
}

declare module 'claude-code' {
  interface PluginState {
    'agent-debrief': {
      reviews: Record<string, Review | FinishedReview>
      refuterIds: RefuterId[]
      inbound: InboundEntry[]
      shownList: ShownList | null
      brief: BriefView | null
      map: MapView | null
      /** The status line warning (a ledger write or the agent list failed), kept so a reload does not lose it. */
      statusWarning: string | null
      /** Per session id: the answers already told (bundle key @ last answer time), kept so a reload does not tell them again or lose them. */
      toldAnswers: Record<string, string[]> | null
    }
  }
}
