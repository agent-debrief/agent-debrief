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
}

export type BriefView = {
  at: number
  done: number
  running: number
  remaining: number
  rows: BriefRow[]
  candidates: CandidateRow[]
  listId?: string
  /** Fixed words shown after `/debrief run`: started count and refusals. */
  runNote?: string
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
}

export type MapView = {
  at: number
  sessions: number
  edges: MapEdge[]
  unlinked?: number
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
    }
  }
}
