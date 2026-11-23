// The path guard with POSIX paths, through the plugin (DESIGN.md §7 condition 8). They check where Claude Code takes
// POSIX paths as they are (Linux; on macOS inferred from the CI pass of 2026-11-23, see posixEngine). On Windows the test kit turns them into drive paths, so
// each case ends early there and counts as a pass. On Windows the same rules are covered by Windows-shaped tests:
// reads inside and outside, links and secret names in hooks.test.ts and guard.test.ts, Grep and Glob without a path in
// hooks.test.ts and final.test.ts, result names outside or under a link in hooks.test.ts ("result names through the
// plugin"); the refusal of `\` in a POSIX path only by the unit test in tests/verify.test.ts.
// Synthetic data only.
import { describe, expect, test } from 'claude-code/testing'

import { AGENT, refuterInfo, runningReview, world } from './fixtures/world'

/**
 * Whether Claude Code hands a POSIX path to the plugin's fs.stat as it is. The test runtime has no `process` and the
 * test's `$` has no `fs`, so one Read through the plugin tells. The only other answer allowed is the Windows one (the
 * path reached fs.stat as a drive path): anything else fails the test, so a broken detection never skips silently.
 */
async function posixEngine($: any, w: { stats: string[] }): Promise<boolean> {
  await $.tool.call({ tool: 'Read', file_path: `${T}/probe-posix`, agentId: AGENT } as never)
  if (w.stats.includes(`${T}/probe-posix`)) return true
  expect(w.stats.some(p => /^[A-Za-z]:[\\/]srv[\\/]work[\\/]answerer[\\/]probe-posix$/.test(p))).toBe(true)
  return false
}
const NOW = 1_000_000
const T = '/srv/work/answerer'
const READ_OK = { result: { type: 'text', file: { filePath: 'x', content: 'ok' } } as never }
const live = (extra: Record<string, unknown> = {}) => ({ state: { reviews: runningReview(NOW, { target: T }) }, agents: [refuterInfo()], ...extra })
const read = ($: any, file_path: string) => $.tool.call({ tool: 'Read', file_path, agentId: AGENT } as never)

describe('condition 8 with POSIX paths (checked off Windows; on Windows each case ends early)', () => {
  // End to end: each of these is refused through the plugin. Several rules may refuse one path; each rule alone is
  // tested in tests/verify.test.ts (spelling, inside, forbidden names).
  test('end to end: a file inside is read; outside, a sibling, `..`, a relative path and a secret file are refused', async ($, on) => {
    const w = world(on, live())
    on('tool.call', () => READ_OK)
    if (!(await posixEngine($, w))) return
    expect((await read($, `${T}/src/a.ts`)).deny).toBe(undefined)
    for (const p of ['/srv/work/other/a.ts', '/srv/work/answerer2/a.ts', `${T}/../other/a.ts`, 'src/a.ts', `${T}/.env`, `${T}/.ssh/id_ed25519`]) {
      expect(typeof (await read($, p)).deny).toBe('string')
    }
  })

  test('a backslash in a POSIX name is refused (it is a name character there, not a separator)', async ($, on) => {
    const w = world(on, live())
    on('tool.call', () => READ_OK)
    if (!(await posixEngine($, w))) return
    // Inside the target and harmless as a POSIX name: only the rule that refuses `\` off Windows refuses it.
    expect(typeof (await read($, `${T}/a\\b.txt`)).deny).toBe('string')
    expect((await read($, `${T}/ab.txt`)).deny).toBe(undefined)
  })

  test('a link whose real path is outside is refused; a folder on the way that is a link is refused even when realPath stays inside', async ($, on) => {
    const w = world(on, live({ real: { [`${T}/out/leak.txt`]: '/home/u/outside.txt' }, links: (p: string) => p === `${T}/linked` }))
    on('tool.call', () => READ_OK)
    if (!(await posixEngine($, w))) return
    expect(typeof (await read($, `${T}/out/leak.txt`)).deny).toBe('string')
    expect(typeof (await read($, `${T}/linked/a.txt`)).deny).toBe('string')
    expect((await read($, `${T}/plain/a.txt`)).deny).toBe(undefined)
  })

  test('Grep without a path gets the POSIX target; result names outside or under a link are dropped', async ($, on) => {
    let seen: unknown
    const w = world(on, live({ links: (p: string) => p === `${T}/linked` }))
    on('tool.call', (_: unknown, e: any) => {
      seen = e.path
      return { result: { mode: 'files_with_matches', filenames: [`${T}/a.txt`, `${T}/linked/b.txt`, '/etc/passwd'], numFiles: 3 } as never }
    })
    if (!(await posixEngine($, w))) return
    const r = await $.tool.call({ tool: 'Grep', pattern: 'x', agentId: AGENT } as never)
    expect(seen).toBe(T)
    expect((r.result as { filenames: string[] }).filenames).toEqual([`${T}/a.txt`])
  })

  test('Glob without a path gets the POSIX target; result names outside or under a link are dropped', async ($, on) => {
    let seen: unknown
    const w = world(on, live({ links: (p: string) => p === `${T}/linked` }))
    on('tool.call', (_: unknown, e: any) => {
      seen = e.path
      return { result: { durationMs: 1, numFiles: 3, filenames: [`${T}/a.txt`, `${T}/linked/b.txt`, '/etc/passwd'], truncated: false } as never }
    })
    if (!(await posixEngine($, w))) return
    const r = await $.tool.call({ tool: 'Glob', pattern: '*', agentId: AGENT } as never)
    expect(seen).toBe(T)
    expect((r.result as { filenames: string[] }).filenames).toEqual([`${T}/a.txt`])
  })
})
