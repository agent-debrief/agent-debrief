// A minimal in-memory stand-in for the plugin's `$`, for unit tests of functions that take `$`.
// Only the nouns those functions use are present; anything else is undefined on purpose.
import type { EngineInterface } from 'claude-code'

export type Fake = {
  $: EngineInterface
  data: Map<string, unknown>
  statuses: (string | undefined)[]
  sleeps: number[]
  calls: string[]
  /** Makes the next `n` calls of `op` reject. */
  failNext: (op: 'get' | 'set' | 'delete' | 'keys', n: number) => void
  now: { value: number }
  /** $.state values by key. */
  state: Map<string, unknown>
  /** Answers $.agent.spawn; default gives an agentId. */
  spawn: { answer: (e: Record<string, unknown>) => Promise<Record<string, unknown>> }
  agents: { list: unknown[] }
  /** Makes $.state.get reject. */
  stateFails: { value: boolean }
}

export function fakeEngine(entries: Record<string, unknown> = {}, now = 0): Fake {
  const data = new Map<string, unknown>(Object.entries(entries).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))]))
  const statuses: (string | undefined)[] = []
  const sleeps: number[] = []
  const calls: string[] = []
  const failing: Record<string, number> = { get: 0, set: 0, delete: 0, keys: 0 }
  const clock = { value: now }
  const state = new Map<string, unknown>()
  const spawn = { answer: async (_: Record<string, unknown>) => ({ model: 'm', agentId: 'spawnedagent01' }) as Record<string, unknown> }
  const agents = { list: [] as unknown[] }
  const stateFails = { value: false }
  const gate = (op: string) => {
    calls.push(`store.${op}`)
    if ((failing[op] ?? 0) > 0) {
      failing[op] = (failing[op] ?? 0) - 1
      throw new Error('Lock file is already being held')
    }
  }
  const $ = {
    store: {
      get: async (k: string) => {
        gate('get')
        const v = data.get(k)
        return v === undefined ? undefined : JSON.parse(JSON.stringify(v))
      },
      set: async (k: string, v: unknown) => {
        gate('set')
        data.set(k, JSON.parse(JSON.stringify(v)))
      },
      delete: async (k: string) => {
        gate('delete')
        data.delete(k)
      },
      keys: async () => {
        gate('keys')
        return [...data.keys()]
      },
    },
    clock: {
      now: async () => clock.value,
      sleep: async (ms: number) => {
        sleeps.push(ms)
      },
    },
    ui: {
      status: (t: string | undefined) => {
        statuses.push(t)
      },
    },
    session: {
      id: async () => '11111111-1111-4111-8111-111111111111',
      root: async () => 'C:/work/asker',
    },
    state: {
      get: async (ref: { key: string }) => {
        if (stateFails.value) throw new Error('state down')
        return { value: state.get(ref.key), version: state.has(ref.key) ? 1 : 0 }
      },
      set: async (ref: { key: string }, value: unknown) => {
        state.set(ref.key, JSON.parse(JSON.stringify(value)))
        return { isSet: true, version: 2 }
      },
    },
    agent: {
      spawn: (e: Record<string, unknown>) => spawn.answer(e),
      list: async () => agents.list,
    },
    fs: {
      stat: async (p: string) => ({ kind: 'dir', size: 0, mtimeMs: 0, isLink: false, realPath: p }),
    },
  } as unknown as EngineInterface
  return {
    $,
    data,
    statuses,
    sleeps,
    calls,
    failNext: (op, n) => {
      failing[op] = n
    },
    now: clock,
    state,
    spawn,
    agents,
    stateFails,
  }
}
