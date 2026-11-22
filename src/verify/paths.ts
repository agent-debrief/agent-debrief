// Path rules shared by the target-folder refusal and the refuter's path guard (DESIGN.md §③).
// Pure functions: no file system calls. A spelling that fails here is never stat'ed.

/** Bidi controls, zero-width marks, C1 controls, and the other characters HFS+ may drop from names. */
const ODD = /[‪-‮⁦-⁩​-‏﻿­͏᠎⁪-⁯\u0080-\u009F\u061C]/
const CONTROL = /[\u0000-\u001F\u007F]/
const AUTO_MOUNT = /^\/(?:net|network|afs|smb|\.vol)(?:\/|$)/i

/** A target is a Windows path when its real path starts with a drive letter. */
export const isWindowsPath = (p: string): boolean => /^[A-Za-z]:[\\/]/.test(p)

/**
 * The spelling with separators unified (Windows only), the drive letter upper-cased, and a trailing
 * separator removed. Nothing else changes: the "inside the folder" test compares this literally.
 * Returns null for a POSIX path holding `\`, which is a file-name character there.
 */
export function canon(p: string, win: boolean): string | null {
  let s = p
  if (win) s = s.replace(/\\/g, '/')
  else if (s.includes('\\')) return null
  if (win && /^[a-z]:/.test(s)) s = s[0]!.toUpperCase() + s.slice(1)
  while (s.length > 1 && s.endsWith('/') && !(win && /^[A-Z]:\/$/.test(s))) s = s.slice(0, -1)
  return s
}

/** Fixed reason words (stored in `denied`; no paths). */
export type Reason = '철자' | '네트워크' | '상대 경로' | '폴더 밖' | '금지 이름' | '링크' | '이상한 글자'

/**
 * The spelling checks that run before any stat (§③ "철자로 먼저 거른다").
 * `win` is the target's platform. Returns a reason, or null when the spelling may be stat'ed.
 */
export function spellingProblem(p: unknown, win: boolean): Reason | null {
  if (typeof p !== 'string' || p.length === 0 || p.length > 4096) return '철자'
  if (CONTROL.test(p)) return '철자'
  if (ODD.test(p)) return '이상한 글자'
  if (AUTO_MOUNT.test(p.replace(/\\/g, '/'))) return '네트워크'
  if (p.startsWith('\\\\') || p.startsWith('//') || p.startsWith('\\/') || p.startsWith('/\\')) return '네트워크'
  if (p.startsWith('~')) return '상대 경로'
  const c = canon(p, win)
  if (c === null) return '철자'
  let rest: string
  if (win) {
    if (!/^[A-Z]:\//.test(c)) return '상대 경로'
    rest = c.slice(3)
    if (rest.includes(':')) return '철자'
  } else {
    if (!c.startsWith('/')) return '상대 경로'
    rest = c.slice(1)
  }
  if (rest === '') return null
  for (const seg of rest.split('/')) {
    if (seg === '' || seg === '.' || seg === '..') return '철자'
    if (seg.endsWith('.') || seg.endsWith(' ')) return '철자'
    if (/~\d/.test(seg)) return '철자'
  }
  return null
}

/** True when `p` (canon) is the folder `root` (canon) itself, or inside it. Literal comparison. */
export function within(p: string, root: string, allowEqual: boolean): boolean {
  if (p === root) return allowEqual
  const base = root.endsWith('/') ? root : root + '/'
  return p.startsWith(base)
}

/** The part of `p` under `root`, as segments (both canon, `p` within `root`). */
export function relSegments(p: string, root: string): string[] {
  if (p === root) return []
  const base = root.endsWith('/') ? root : root + '/'
  return p.slice(base.length).split('/').filter(s => s !== '')
}

const FILE_GLOBS = [
  '.env', '.env.*', '.envrc', '.dev.vars', '*.pem', '*.key', '*.p12', '*.pfx', '*.kdbx', '*.tfstate', '*.tfstate.*',
  '*.tfvars', '*.tfvars.json', '.yarnrc.yml', 'id_rsa*', 'id_ed25519*', 'credentials*', '.credentials*', '.npmrc', '.pypirc', '.netrc',
  '.git-credentials', '.claude.json', 'id_ecdsa*', 'id_dsa*', '.pgpass', '*.jks', '*.keystore', '.htpasswd',
  '.vault-token', '*service-account*.json', '*.env', '*.ppk', 'secrets.*', '*firebase-adminsdk*.json', '.my.cnf',
  '.s3cfg', 'kubeconfig', '*.ovpn', '*.p8', 'client_secret*.json', 'token.json', '*.asc', '.bash_history', '.zsh_history',
] as const

const DIRS = new Set(['.git', '.ssh', '.aws', '.azure', '.terraform', '.claude', '.config', '.docker', '.kube', '.gnupg', 'appdata', 'library'])

const globRe = (g: string) => new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$')
const FILE_RES = FILE_GLOBS.map(globRe)

function forms(seg: string): string[] {
  const n = seg.normalize('NFKC')
  const out = new Set([n.toLowerCase(), n.toUpperCase().toLowerCase()])
  // A segment with non-ASCII characters is also judged with them taken out.
  // eslint-disable-next-line no-control-regex
  if (/[^\x00-\x7F]/.test(n)) {
    const ascii = n.replace(/[^\x00-\x7F]/g, '')
    out.add(ascii.toLowerCase())
  }
  return [...out]
}

/** True when one segment is a forbidden file name or folder name. */
export function isForbiddenSegment(seg: string): boolean {
  return forms(seg).some(f => DIRS.has(f) || FILE_RES.some(re => re.test(f)))
}

/** True when any segment of the path below the target is forbidden (a folder anywhere, or the name). */
export function isForbidden(segments: readonly string[]): boolean {
  return segments.some(isForbiddenSegment)
}

/**
 * Glob patterns the refuter may give (`Glob.pattern`, `Grep.glob`): no absolute path, no `..`,
 * no `:`, `\\`, `//`, no brace or comma branch that starts a path, no leading `-`.
 */
export function patternProblem(p: unknown): boolean {
  if (p === undefined) return false
  if (typeof p !== 'string' || p.length === 0 || p.length > 1000) return true
  if (CONTROL.test(p) || ODD.test(p)) return true
  if (p.startsWith('-')) return true
  if (p.startsWith('/') || p.startsWith('\\') || p.startsWith('~') || /^[A-Za-z]:/.test(p)) return true
  if (p.includes(':') || p.includes('\\\\') || p.includes('//')) return true
  if (/(^|[\\/{,])\.\.([\\/},]|$)/.test(p)) return true
  if (/[{,]\s*(?:[\\/~]|[A-Za-z]:)/.test(p)) return true
  if (braceMakesDots(p)) return true
  return false
}

/**
 * A brace group that could expand into `.` or `..` (`.{.,}/x`, `{..}`, `{.,}.`), or nested braces:
 * refused, since the search would then start above the folder before the names are filtered.
 */
function braceMakesDots(p: string): boolean {
  let depth = 0
  let start = -1
  for (let i = 0; i < p.length; i++) {
    if (p[i] === '{') {
      if (depth > 0) return true
      depth = 1
      start = i
    } else if (p[i] === '}' && depth > 0) {
      depth = 0
      const alts = p.slice(start + 1, i).split(',')
      if (alts.some(a => a === '' || a.startsWith('.') || a.endsWith('.'))) return true
    }
  }
  return depth > 0
}

// ---- target folder refusal (§③ "대상 폴더 거부") ----

/** The comparison form for refusal rules: case-folded, separators unified, /System/Volumes/Data prefix removed. */
export function refusalForm(p: string): string | null {
  const win = isWindowsPath(p)
  const c = canon(p, win)
  if (c === null) return null
  let s = c.toLowerCase()
  if (win) s = s[0]!.toUpperCase() + s.slice(1)
  if (!win && /^\/system\/volumes\/data(\/|$)/.test(s)) s = s.slice('/system/volumes/data'.length) || '/'
  return s
}

/** Folders that hold home folders, and their ancestors (refusal form). */
function isHomesParentOrAncestor(f: string): boolean {
  if (/^[A-Z]:\/(users|home)$/i.test(f) || /^[A-Z]:\/?$/i.test(f)) return true
  const posix = ['/', '/users', '/home', '/var', '/var/home', '/mnt', '/volumes', '/system', '/system/volumes', '/system/volumes/data']
  if (posix.includes(f)) return true
  if (/^\/mnt\/[a-z]$/.test(f) || /^\/mnt\/[a-z]\/(users|home)$/.test(f)) return true
  if (/^\/volumes\/[^/]+$/.test(f) || /^\/volumes\/[^/]+\/(users|home)$/.test(f)) return true
  return false
}

export type TargetRefusal =
  | '실제 경로 없음'
  | '금지 이름'
  | '드라이브 맨 위'
  | '홈 폴더'
  | '@ 있음'
  | '이상한 글자'
  | '홈들의 부모'
  | '부탁한 쪽과 겹침'
  | '폴더 모름'
  | '폴더가 바뀜'
  | '시스템 폴더'
  | '링크 확인 실패'

/** Rules that need no file system call on the real path itself. */
export function targetSpellingRefusal(real: string): TargetRefusal | null {
  if (spellingProblem(real, isWindowsPath(real)) !== null) {
    return ODD.test(real) ? '이상한 글자' : '실제 경로 없음'
  }
  if (real.includes('@')) return '@ 있음'
  const f = refusalForm(real)
  if (f === null) return '실제 경로 없음'
  if (/^[A-Z]:\/?$/i.test(f) || f === '/') return '드라이브 맨 위'
  if (isHomesParentOrAncestor(f)) return /^\/(volumes\/[^/]+|mnt\/[a-z])$/.test(f) ? '드라이브 맨 위' : '홈들의 부모'
  if (isSystemFolder(f)) return '시스템 폴더'
  const segs = f.replace(/^[A-Z]:\//i, '').replace(/^\//, '').split('/').filter(Boolean)
  if (isForbidden(segs)) return '금지 이름'
  return null
}

/** Operating-system folders (refusal form): the folder itself or anything inside it. */
const SYSTEM_POSIX = ['/proc', '/sys', '/dev', '/etc', '/usr', '/bin', '/sbin', '/lib', '/lib64', '/boot', '/run', '/var', '/private', '/library', '/system', '/applications', '/opt', '/root', '/tmp']
const SYSTEM_WIN = ['windows', 'program files', 'program files (x86)', 'programdata', 'system volume information', '$recycle.bin']

function isSystemFolder(f: string): boolean {
  const win = /^[A-Z]:\//i.exec(f)
  if (win) {
    const first = f.slice(3).split('/')[0]?.toLowerCase() ?? ''
    return SYSTEM_WIN.includes(first)
  }
  return SYSTEM_POSIX.some(s => f === s || f.startsWith(s + '/'))
}

/** Overlap with the asking session's root: same, an ancestor of it, or inside it (refusal form). */
export function overlaps(target: string, askerRoot: string): boolean {
  const t = refusalForm(target)
  const a = refusalForm(askerRoot)
  if (t === null || a === null) return true
  return t === a || a.startsWith(t.endsWith('/') ? t : t + '/') || t.startsWith(a.endsWith('/') ? a : a + '/')
}

/** Names whose presence right below a folder makes it look like a home folder. */
export const HOME_MARKS = ['.claude.json', '.ssh', 'AppData', '.bash_history', '.zshrc'] as const
