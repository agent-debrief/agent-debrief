// Bundle computation, done by the session that runs /debrief (DESIGN.md §② "묶음 계산").
import type { MsgEntry } from './entries'

export type Msg = MsgEntry & { key: string }

export type Link = { s: Msg; r: Msg }

export type Answer = { r: Msg; s?: Msg; inferred: boolean }

export type Bundle = {
  bundleKey: string
  asker: string
  answerer: string
  requests: Link[]
  answers: Answer[]
  /** Distinct `cwd` values of the answerer's linked sent entries. */
  cwds: (string | null)[]
  /** Time A received the bundle's last answer (0 when there is none). */
  lastAnswerAt: number
  /** True when one answer was placed by time alone ("출처 모름"). */
  inferred: boolean
  /** True when a request or answer text the refuter gets was cut. */
  truncated: boolean
  /** Time B received the bundle's first request. */
  openedAt: number
}

export type Computed = {
  links: Link[]
  bundles: Bundle[]
  /** B→A messages sent before any request from A ("B 의 부탁"). */
  peerRequests: Link[]
  /** Entries in no link and no bundle (shown only by /debrief map all). */
  unlinked: Msg[]
}

const HEAD = /^<cross-session-message [^>]*>/
const FOOT = '</cross-session-message>'
const MIN_LINK = 20

const FROM_NAME = /\sfrom-name="([^"]{1,200})"/

/**
 * The sender's name the engine wrote in the envelope head (`from-name`, the name `ListAgents` and SendMessage
 * use, DESIGN.md §② 1), or null. Only the head is read: the message body cannot supply it.
 */
export function envelopeFromName(text: string): string | null {
  const head = HEAD.exec(text)
  if (!head || head[0].length > 400) return null
  return FROM_NAME.exec(head[0])?.[1] ?? null
}

/** The body inside the engine's envelope, or null when there is no envelope head. */
export function envelopeBody(text: string): string | null {
  const head = HEAD.exec(text)
  if (!head || head[0].length > 400) return null
  let body = text.slice(head[0].length)
  if (body.endsWith(FOOT)) body = body.slice(0, -FOOT.length)
  return body.trim()
}

/**
 * Delivery links: a sent entry joins the earliest unlinked received entry whose body matches it.
 * Sends the engine reported as not delivered go last (DESIGN.md §② 1, §8): every other send links
 * first, so when the same text is sent again after a failure the delivered send takes the received
 * entry, and a failed send links only to a received entry nothing else claims (then it did arrive).
 */
export function computeLinks(msgs: readonly Msg[]): Link[] {
  const linkable = msgs.filter(m => m.kind === 'sent' && m.text.length >= MIN_LINK).sort((a, b) => a.at - b.at)
  const failed = (m: Msg) => m.delivery?.isDelivered === false
  const sents = [...linkable.filter(m => !failed(m)), ...linkable.filter(failed)]
  const receiveds = msgs
    .filter(m => m.kind === 'received')
    .map(r => ({ r, body: envelopeBody(r.text) }))
    .filter((x): x is { r: Msg; body: string } => x.body !== null)
    .sort((a, b) => a.r.at - b.r.at)
  const used = new Set<string>()
  const links: Link[] = []
  for (const s of sents) {
    for (const { r, body } of receiveds) {
      if (used.has(r.key) || r.session === s.session || r.at < s.at) continue
      const same = s.truncated ? body.startsWith(s.text) : body === s.text
      if (!same) continue
      used.add(r.key)
      links.push({ s, r })
      break
    }
  }
  return links.sort((a, b) => a.s.at - b.s.at || a.r.at - b.r.at)
}

type Ev =
  | { at: number; kind: 'request'; link: Link }
  | { at: number; kind: 'answer'; link: Link }
  | { at: number; kind: 'orphan'; r: Msg }

/** Bundles where `asker` asked (v0.1 shows only these for review). */
export function computeBundles(msgs: readonly Msg[], asker: string): Computed {
  const links = computeLinks(msgs)
  const inLink = new Set<string>()
  for (const l of links) {
    inLink.add(l.s.key)
    inLink.add(l.r.key)
  }
  // Peers: everyone A exchanged a linked message with, in either direction.
  const peers = new Set<string>()
  for (const l of links) {
    if (l.s.session === asker && l.r.session !== asker) peers.add(l.r.session)
    if (l.r.session === asker && l.s.session !== asker) peers.add(l.s.session)
  }

  const evsByPeer = new Map<string, Ev[]>()
  for (const peer of peers) {
    const evs: Ev[] = []
    for (const l of links) {
      if (l.s.session === asker && l.r.session === peer) evs.push({ at: l.r.at, kind: 'request', link: l })
      if (l.s.session === peer && l.r.session === asker) evs.push({ at: l.s.at, kind: 'answer', link: l })
    }
    evsByPeer.set(peer, evs)
  }

  // Answers whose sender has no sent entry ("출처 모름"): placed on a peer's timeline only when exactly
  // one peer has received a request from A by then. Placed before bundles are cut, so they close a window.
  const firstRequestAt = new Map<string, number>()
  for (const [peer, evs] of evsByPeer) {
    const t = evs.filter(e => e.kind === 'request').reduce((m, e) => Math.min(m, e.at), Infinity)
    if (Number.isFinite(t)) firstRequestAt.set(peer, t)
  }
  // A short text that a sent entry does match (too short to link) is not "출처 모름": it stays unlinked.
  const shortSent = new Set(msgs.filter(m => m.kind === 'sent' && m.text.length < MIN_LINK).map(m => m.text))
  const orphans = msgs
    .filter(m => m.kind === 'received' && m.session === asker && !inLink.has(m.key))
    .filter(m => {
      const body = envelopeBody(m.text)
      return body !== null && !shortSent.has(body)
    })
    .sort((a, b) => a.at - b.at)
  for (const r of orphans) {
    const open = [...firstRequestAt].filter(([, t]) => t <= r.at).map(([peer]) => peer)
    const only = open.length === 1 ? open[0] : undefined
    if (only !== undefined) evsByPeer.get(only)?.push({ at: r.at, kind: 'orphan', r })
  }

  const rank = (k: Ev['kind']) => (k === 'request' ? 0 : 1)
  const bundles: Bundle[] = []
  const peerRequests: Link[] = []
  for (const peer of [...peers].sort()) {
    const evs = (evsByPeer.get(peer) ?? []).sort((a, b) => a.at - b.at || rank(a.kind) - rank(b.kind))
    let cur: Bundle | null = null
    for (const ev of evs) {
      if (ev.kind === 'request') {
        if (!cur || cur.answers.length > 0) {
          cur = {
            bundleKey: `${asker}|${peer}|${ev.link.s.key}`,
            asker,
            answerer: peer,
            requests: [],
            answers: [],
            cwds: [],
            lastAnswerAt: 0,
            inferred: false,
            truncated: false,
            openedAt: ev.at,
          }
          bundles.push(cur)
        }
        cur.requests.push(ev.link)
      } else if (ev.kind === 'answer') {
        if (cur) cur.answers.push({ r: ev.link.r, s: ev.link.s, inferred: false })
        else peerRequests.push(ev.link)
      } else if (cur) {
        cur.answers.push({ r: ev.r, inferred: true })
        cur.inferred = true
      }
    }
  }

  const inBundle = new Set<string>()
  for (const b of bundles) {
    b.answers.sort((x, y) => x.r.at - y.r.at)
    const cwds = new Set<string | null>()
    for (const a of b.answers) if (a.s) cwds.add(a.s.cwd)
    b.cwds = [...cwds]
    b.lastAnswerAt = b.answers.reduce((m, a) => Math.max(m, a.r.at), 0)
    b.truncated = b.requests.some(l => l.s.truncated) || b.answers.some(a => a.s?.truncated === true)
    for (const l of b.requests) {
      inBundle.add(l.s.key)
      inBundle.add(l.r.key)
    }
    for (const a of b.answers) {
      inBundle.add(a.r.key)
      if (a.s) inBundle.add(a.s.key)
    }
  }
  for (const l of peerRequests) {
    inBundle.add(l.s.key)
    inBundle.add(l.r.key)
  }
  const unlinked = msgs.filter(m => !inBundle.has(m.key))
  return { links, bundles, peerRequests, unlinked }
}

/** The texts the refuter receives: A's request texts and B's linked answer texts only. */
export function bundleTexts(b: Bundle): { requests: { text: string; truncated: boolean }[]; answers: { text: string; truncated: boolean }[] } {
  return {
    requests: b.requests.map(l => ({ text: l.s.text, truncated: l.s.truncated })),
    answers: b.answers.flatMap(a => (a.s ? [{ text: a.s.text, truncated: a.s.truncated }] : [])),
  }
}
