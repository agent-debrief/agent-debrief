// The engine beneath the plugin for hook tests: every call the plugin makes on `$` is answered here.
// Synthetic data only.
import type { AgentInfo, On } from 'claude-code'
import { mock } from 'claude-code/testing'

import { resetReady } from '../../src/brief/command'
import { resetStatus } from '../../src/brief/status'

export const ME = '11111111-1111-4111-8111-111111111111'
export const PEER = '22222222-2222-4222-8222-222222222222'
export const ROOT = 'C:/work/asker'
export const TARGET = 'C:/work/answerer'
export const RID = 'reviewaaaa01'
export const AGENT = 'refagent00000001'

export type WorldOptions = {
  store?: Record<string, unknown>
  state?: Record<string, unknown>
  agents?: AgentInfo[] | (() => AgentInfo[])
  /** path → realPath; a path missing here stats as itself; null makes stat fail. */
  real?: Record<string, string | null>
  /** Paths that exist (for fs.stat without resolve); by default every path exists except home marks. */
  missing?: (p: string) => boolean
  /** Paths whose own stat (without resolve) says isLink: true, read at every call; by default none. */
  links?: (p: string) => boolean
  /** Paths whose stat answers without an isLink field (an engine that stopped saying it). */
  noIsLink?: (p: string) => boolean
  now?: number
  version?: string
  /** session.version's `base`, when it differs from `version` (null leaves it out). */
  base?: string | null
  /** session.version rejects. */
  versionFails?: boolean
  placed?: boolean
  spawnId?: string | null
  /** Return true to refuse the n-th spawn (counted from 1). */
  denySpawn?: (n: number) => boolean
  /** Sees every spawn request. */
  onSpawn?: (e: Record<string, unknown>) => void
  /** Return true to refuse this store.set. */
  refuseSet?: (key: string) => boolean
  /** agent.list rejects. */
  listFails?: boolean
  /** ui.notify answers isSent false. */
  notifyUnsent?: boolean
  /** clock.now rejects (makes the plugin's hooks throw, so their .catch handlers answer). */
  clockFails?: boolean
  /** state.get rejects. */
  stateFails?: boolean
  /** Return true to refuse this state.set. */
  refuseState?: (key: string) => boolean
  /** store.keys rejects. */
  keysFail?: boolean
  /** Runs before each store.keys answer (a test can hold one read there). */
  beforeKeys?: () => Promise<void> | void
  /** The session id, read at every call (to imitate /clear). */
  sessionId?: () => string
}

export type World = {
  clock: ReturnType<typeof mock.clock>
  stats: string[]
  statuses: (string | undefined)[]
  notes: string[]
  spawns: unknown[]
  stateWrites: { key: string; value: unknown }[]
  state: Map<string, unknown>
  store: Map<string, unknown>
  registered: { kind: string; spec: unknown }[]
}

export function world(on: On, o: WorldOptions = {}): World {
  // Each case starts with an empty status line (src/brief/status.ts keeps what it last sent), and an earlier case's
  // count still running writes nothing into this one (src/brief/command.ts readyEpoch).
  resetReady()
  resetStatus()
  const store = new Map<string, unknown>(Object.entries(o.store ?? {}).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))]))
  on('store.get', (_, e) => ({ value: store.has(e.key) ? JSON.parse(JSON.stringify(store.get(e.key))) : undefined }))
  on('store.set', (_, e) => {
    if (o.refuseSet?.(e.key)) throw new Error('Lock file is already being held')
    store.set(e.key, JSON.parse(JSON.stringify(e.value)))
    return { value: undefined as never }
  })
  on('store.delete', (_, e) => {
    store.delete(e.key)
    return { value: undefined as never }
  })
  on('store.keys', async () => {
    await o.beforeKeys?.()
    if (o.keysFail) throw new Error('held')
    return { value: [...store.keys()] }
  })
  const clock = o.clockFails ? failingClock(on) : mock.clock(on, { now: o.now ?? 1_000_000 })
  const stats: string[] = []
  const statuses: (string | undefined)[] = []
  const notes: string[] = []
  const spawns: unknown[] = []
  const stateWrites: { key: string; value: unknown }[] = []
  const registered: { kind: string; spec: unknown }[] = []
  const state = new Map<string, unknown>(Object.entries(o.state ?? {}))
  on('session.id', () => ({ value: o.sessionId ? o.sessionId() : ME }))
  on('session.root', () => ({ value: ROOT }))
  on('session.version', () => {
    if (o.versionFails) throw new Error('version down')
    const version = o.version ?? '2.1.318'
    const base = o.base === undefined ? version : o.base
    return { value: (base === null ? { version } : { version, base }) as never }
  })
  on('agent.list', () => {
    if (o.listFails) throw new Error('down')
    return { value: typeof o.agents === 'function' ? o.agents() : (o.agents ?? []) }
  })
  on('agent.register', (_, e) => {
    registered.push({ kind: 'agent', spec: e })
    return { value: undefined as never }
  })
  on('command.register', (_, e) => {
    registered.push({ kind: 'command', spec: e })
    return { value: undefined as never }
  })
  let spawnCount = 0
  on('agent.spawn', (_, e) => {
    if (o.denySpawn?.(++spawnCount)) return { deny: 'no' } as never
    o.onSpawn?.(e as never)
    return (o.spawnId === null ? { deny: 'no' } : { model: 'm', agentId: o.spawnId ?? AGENT }) as never
  })
  on('ui.open', () => ({ value: o.placed === false ? { isPlaced: false as const, reason: 'narrow' } : { isPlaced: true as const } }))
  on('ui.status', (_, e) => {
    statuses.push((e as { text?: string }).text)
    return { value: undefined as never }
  })
  on('ui.notify', (_, e) => {
    notes.push(String((e as { text?: unknown }).text))
    return { value: (o.notifyUnsent ? { isSent: false, reason: 'no channel' } : { isSent: true }) as never }
  })
  on('ui.toast', (_, e) => {
    notes.push(String((e as { text?: unknown }).text))
    return { value: undefined as never }
  })
  on('fs.stat', (_, e) => {
    // On Linux the test kit takes these synthetic Windows paths (C:/work/...) as relative and puts its own folder in
    // front (…/repo/C:/work/x; seen 2026-11-22); macOS passes the same tests (CI, 2026-11-23; whether its kit puts the folder in front too was not looked at). The part before the drive letter is
    // dropped, so every platform answers for, and records, the same synthetic path (docs/STRUCTURE.md, CI). Only a
    // POSIX folder in front is dropped: it starts with a single `/` and holds no `\` or `:` (a later `//` is allowed),
    // so a Windows path, a device path (`\\?\C:\x`, `//?/C:/x`) or a network path is left as is. A test folder at `/`
    // itself, or one whose name holds `:` or `\`, is not dropped; one that holds a drive-like part (`/a/C:/b/…`) is
    // dropped only up to that part. Either way the tests then fail, they do not pass wrongly. A
    // drive root comes back without its separator there (…/repo/C:), so it gets it back. POSIX test paths therefore
    // must not hold a `X:` segment (tests/posix.test.ts).
    const kit = /^\/(?!\/)[^\\:]*?\/(?=[A-Za-z]:(?:[\\/]|$))/.exec(e.path)
    const path = kit ? e.path.slice(kit[0].length).replace(/^([A-Za-z]:)$/, '$1/') : e.path
    stats.push(path)
    const key = path.split('\\').join('/')
    const real = o.real && key in o.real ? o.real[key] : path
    if (real === null) throw new Error('ENOENT')
    if (!e.resolve && (o.missing ? o.missing(key) : /\/(\.claude\.json|\.ssh|AppData|\.bash_history|\.zshrc|Library|Desktop|Documents)$/.test(key))) throw new Error('ENOENT')
    const isLink = !e.resolve && o.links?.(key) === true
    return { value: { kind: 'file', size: 1, mtimeMs: 0, ...(o.noIsLink?.(key) ? {} : { isLink }), ...(e.resolve ? { realPath: real } : {}) } as never }
  })
  on('state.get', (_, e) => {
    if (o.stateFails) throw new Error('state down')
    const key = (e as { key: string }).key
    return { value: { value: state.get(key), version: state.has(key) ? 1 : 0 } as never }
  })
  on('state.set', (_, e) => {
    const { key, value } = e as unknown as { key: string; value: unknown }
    // A deny makes the caller's call reject (a throwing test hook is skipped instead).
    if (o.refuseState?.(key)) return { deny: 'state refused' } as never
    state.set(key, value)
    stateWrites.push({ key, value })
    return { value: { isSet: true, version: 2 } as never }
  })
  return { clock, stats, statuses, notes, spawns, stateWrites, state, store, registered }
}

/** A running review of this session, as $.state holds it. */
export function runningReview(now: number, extra: Record<string, unknown> = {}) {
  return {
    [RID]: {
      target: TARGET,
      bundleKey: `${ME}|${PEER}|msg:${ME}:1-aaaaaa`,
      agentId: AGENT,
      status: 'running',
      startedAt: now - 1000,
      calls: 0,
      readPaths: [],
      denied: { count: 0, reasons: [] },
      ...extra,
    },
  }
}

export const refuterInfo = (id = AGENT): AgentInfo =>
  ({ id, type: 'agent-debrief:refuter', description: `agent-debrief review ${RID}`, status: 'running', spawnedBy: 'agent-debrief' }) as AgentInfo

/** A clock whose now() rejects; sleep resolves at once. */
function failingClock(on: On): ReturnType<typeof mock.clock> {
  on('clock.now', () => {
    throw new Error('clock down')
  })
  on('clock.sleep', () => ({ value: undefined as never }))
  const noop = async () => {}
  return { now: () => 0, advance: noop, set: noop, settle: noop } as unknown as ReturnType<typeof mock.clock>
}
