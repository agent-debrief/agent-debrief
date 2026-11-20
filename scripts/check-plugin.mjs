// CI check for DESIGN.md §7 conditions 1 and 2. Node built-ins only; run from the repository root:
//   node scripts/check-plugin.mjs
// It runs `claude plugin validate . --json` and compares what the module hooks and calls with the allow-list,
// then checks the source rules that validate cannot see. Exit code 1 on any mismatch.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const HOOKS = [
  'session.start', 'session.send', 'session.receive', 'command.run', 'ui.render', 'agent.offer', 'turn.complete', 'tool.call',
  'tool.check', 'prompt.submit', 'session.append', 'agent.spawn', 'prompt.mention', 'prompt.attachment', 'turn.start',
]
const CALLS = [
  'store.get', 'store.set', 'store.keys', 'store.delete', 'session.id', 'session.root', 'session.version', 'agent.register', 'agent.spawn',
  'agent.list', 'fs.stat', 'command.register', 'ui.open', 'ui.resolve', 'ui.notify', 'ui.toast', 'ui.status', 'state.get', 'state.set',
  'clock.now', 'clock.sleep',
]
const GATED = ['tool.call', 'tool.check', 'agent.offer', 'prompt.submit', 'session.send', 'session.receive', 'agent.spawn', 'prompt.mention']
const FORBIDDEN_SOURCE = [/\bfetch\s*\(/, /\bWebSocket\b/, /\bEventSource\b/, /\bXMLHttpRequest\b/, /\bsendBeacon\b/, /\bimport\s*\(/]

const problems = []
const fail = msg => problems.push(msg)

const raw = execFileSync('claude', ['plugin', 'validate', '.', '--json'], { encoding: 'utf8', shell: process.platform === 'win32' })
const report = JSON.parse(raw)
if (!report.success) fail('claude plugin validate reported errors')

const hooksEntry = (report.contents ?? []).find(c => c.type === 'hooks')
const notes = hooksEntry?.notes ?? []
// A long list can be split over several notes (2.1.325 splits the calls list in two): read them all.
const line = prefix => notes.filter(n => n.includes(prefix)).map(n => n.slice(n.indexOf(prefix))).join(' ')
const after = (text, label) => text.split(label).join(' ')

const hooked = new Set([...after(line(' hooks: '), ' hooks: ').replace(/\{[^}]*\}/g, '').matchAll(/([a-z]+\.[a-z]+)/g)].map(m => m[1]))
const same = (a, b) => a.size === b.size && [...a].every(x => b.has(x))
if (!same(hooked, new Set(HOOKS))) fail(`hooks differ: got ${[...hooked].sort().join(', ')}`)
if (!line(' hooks: ').includes('agent.offer{agent=agent-debrief:refuter}')) fail('agent.offer must be matched to agent-debrief:refuter')

const called = new Set([...after(line(' calls: '), ' calls: ').matchAll(/\$\.([a-z]+\.[a-z]+)/g)].map(m => m[1]))
if (!same(called, new Set(CALLS))) fail(`calls differ: got ${[...called].sort().join(', ')}`)

const gating = hooksEntry?.gatingHooks ?? []
for (const g of GATED) {
  const hit = gating.find(x => String(x.hook).replace(/\{.*$/, '') === g)
  if (!hit) fail(`${g} is not listed as a gating hook`)
  else if (!hit.hasCatch) fail(`${g} has no .catch`)
}

const manifest = JSON.parse(readFileSync('.claude-plugin/plugin.json', 'utf8'))
if (manifest.dependencies) fail('plugin.json must not list dependencies')
if (existsSync('package.json')) fail('the repository must not hold a package.json')

const config = readFileSync('src/config.ts', 'utf8')
if (!/export const ACCEPT_SDK_ORIGIN = false\b/.test(config)) fail('ACCEPT_SDK_ORIGIN must be false in src/config.ts')

const files = []
const walk = dir => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p)
    else if (/\.(ts|tsx|js|mjs)$/.test(name)) files.push(p)
  }
}
walk('src')
walk('hooks')
for (const f of files) {
  const text = readFileSync(f, 'utf8')
  for (const re of FORBIDDEN_SOURCE) if (re.test(text)) fail(`${f}: forbidden ${re}`)
}

// session.append and prompt.attachment: validate may not list them as gates, so the source must show a .catch.
const register = readFileSync('hooks/register.tsx', 'utf8')
for (const ev of ['session.append', 'prompt.attachment']) {
  const at = register.indexOf(`on('${ev}'`)
  const nextOn = register.indexOf("\n  on('", at + 1)
  const body = register.slice(at, nextOn < 0 ? undefined : nextOn)
  if (at < 0 || !body.includes('.catch(')) fail(`${ev} has no .catch in hooks/register.tsx`)
}

// Condition 1: the tests pass, and the type check passes where the engine's type files are laid.
const testOut = (() => {
  try {
    return execFileSync('claude', ['plugin', 'test', '.'], { encoding: 'utf8', shell: process.platform === 'win32', stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (err) {
    return String(err.stdout ?? '') + String(err.stderr ?? '')
  }
})()
const failLine = /(?:^|\n)\s*(\d+) fail\b/.exec(testOut)
/** The names of the failing tests and their first error lines, so a failure says which test it was. */
const failures = out => out.split('\n').filter((l, i, all) => /^\(fail\)/.test(l) || (i > 0 && /^\(fail\)/.test(all[i - 1] ?? ''))).join('\n').slice(0, 3000)
if (!failLine || failLine[1] !== '0') fail(`claude plugin test did not pass${failLine ? '' : ' (no "N fail" line in its output)'}\n${failures(testOut)}`)
// Condition 1: the same tests in a copy whose ACCEPT_SDK_ORIGIN is true (only that copy accepts `sdk`).
{
  const copy = mkdtempSync(join(tmpdir(), 'agent-debrief-sdk-'))
  try {
    cpSync('.', copy, { recursive: true, filter: src => !/[\\/](\.git|node_modules)([\\/]|$)/.test(src) })
    const cfg = join(copy, 'src', 'config.ts')
    const flipped = readFileSync(cfg, 'utf8').replace('export const ACCEPT_SDK_ORIGIN = false', 'export const ACCEPT_SDK_ORIGIN = true')
    writeFileSync(cfg, flipped)
    let out = ''
    try {
      out = execFileSync('claude', ['plugin', 'test', copy], { encoding: 'utf8', shell: process.platform === 'win32', stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (err) {
      out = String(err.stdout ?? '') + String(err.stderr ?? '')
    }
    const m = /(?:^|\n)\s*(\d+) fail\b/.exec(out)
    if (!m || m[1] !== '0') fail(`claude plugin test failed in the ACCEPT_SDK_ORIGIN=true copy\n${failures(out)}`)
  } finally {
    rmSync(copy, { recursive: true, force: true })
  }
}

if (existsSync('.claude-plugin/types/claude-code/index.d.ts')) {
  try {
    execFileSync('npx', ['-y', '-p', 'typescript@5.6.3', 'tsc', '-p', '.'], { encoding: 'utf8', shell: process.platform === 'win32', stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (err) {
    fail(`tsc -p . failed: ${String(err.stdout ?? '').slice(0, 2000)}`)
  }
} else if (process.argv.includes('--require-tsc')) {
  fail('tsc could not run: .claude-plugin/types/ is not laid (see docs/STRUCTURE.md, 타입 검사)')
} else {
  console.log('… tsc skipped: .claude-plugin/types/ is not laid (see docs/STRUCTURE.md, 타입 검사); pass --require-tsc to fail instead')
}

if (problems.length) {
  for (const p of problems) console.error(`✘ ${p}`)
  process.exit(1)
}
console.log('✔ allow-list, gates, manifest and source rules match DESIGN.md §7 conditions 1 and 2')
