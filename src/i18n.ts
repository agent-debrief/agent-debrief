// The words this plugin shows: English by default, Korean when the `language` option is `ko`
// (plugin.json userConfig, a /config row; a change reloads the module, so register sets it again).
// Values kept in the ledger and in $.state as codes (refusal words, statuses, guard words) stay in
// their stored spelling; `label` turns them into the current language where they are drawn.

export type Lang = 'en' | 'ko'

let current: Lang = 'en'

/** Sets the language from the plugin's options; anything but 'ko' is English. */
export function setLang(value: unknown): void {
  current = value === 'ko' ? 'ko' : 'en'
}

export function lang(): Lang {
  return current
}

const P = 'agent-debrief: '

/** A gap of time in whole units: under a minute, minutes, hours and minutes, days and hours. */
function span(ms: number, u: { lt1: string; m: (n: number) => string; h: (n: number) => string; d: (n: number) => string; join: string }): string {
  const min = Math.floor(Math.max(0, ms) / 60_000)
  if (min < 1) return u.lt1
  if (min < 60) return u.m(min)
  const h = Math.floor(min / 60)
  if (h < 24) return min % 60 ? `${u.h(h)}${u.join}${u.m(min % 60)}` : u.h(h)
  const d = Math.floor(h / 24)
  return h % 24 ? `${u.d(d)}${u.join}${u.h(h % 24)}` : u.d(d)
}
const SPAN_EN = { lt1: 'within a minute', m: (n: number) => `${n} min`, h: (n: number) => `${n} h`, d: (n: number) => `${n} d`, join: ' ' }
const SPAN_KO = { lt1: '1분 안에', m: (n: number) => `${n}분`, h: (n: number) => `${n}시간`, d: (n: number) => `${n}일`, join: ' ' }

const EN = {
  // /debrief replies (command.ts)
  human: 'A person must type this command',
  usage: 'Usage: /debrief [run|map|clean]',
  showFirst: 'Check the target folders in the panel, then type /debrief run again',
  version: (min: string) => `agent-debrief needs a Claude Code release ${min} or later. This version is older, a development build, or could not be read, and the plugin's guards were not checked on it. To go ahead anyway: /debrief run anyway`,
  uncheckedVersion: (v: string) => `Note: agent-debrief has not been checked on Claude Code ${v} yet. Its guards rely on how the checked versions behaved; if this version changed that, the refuter's report could reach this conversation or the refuter could read outside the target folder`,
  shown: (done: number, running: number, left: number) => `Reviewed ${done} · reviewing ${running} · to review ${left}. The brief is in the agent-debrief panel`,
  runBusy: 'Another /debrief run is in progress',
  runNote: (started: number, refused: number, noRoom: number) => `Started ${started}, refused ${refused}, over the limit ${noRoom}`,
  runResult: (started: number, refused: number) => `Started ${started}, refused ${refused}`,
  mapOpened: 'Map opened. It is in the agent-debrief panel',
  cleaned: (n: number) => `Removed records: ${n}`,
  cleanedAll: (n: number) => `Removed everything (records: ${n})`,
  briefTitle: 'agent-debrief brief',
  commandDescription: "agent-debrief: check other sessions' answers against their own files (run · map · clean)",
  refuterDescription: 'Refuter for agent-debrief. Only this plugin runs it.',
  // brief pane (render.ts)
  noBrief: 'No brief yet. Type /debrief.',
  paneHead: (time: string) => `agent-debrief · brief · updated ${time}`,
  // Pane texts fit 45 cells (a Korean letter counts two); a longer one is cut into lines with \n (render.ts splits them).
  briefHead: (done: number, running: number, left: number, refused: number) => `Reviewed ${done} · reviewing ${running} · to review ${left}${refused > 0 ? `\nWon't start ${refused}` : ''}`,
  toReviewHead: 'To review',
  runHint: '/debrief run reviews the ▶ rows (up to 5).\n· rows wait for a later run.',
  refusedHead: "Won't start",
  reviewingHead: 'Reviewing',
  resultsHead: 'Results',
  askedAt: (time: string) => `asked ${time}`,
  answeredAt: (time: string, gap: number | null) => `answered ${time}${gap === null ? '' : gap < 60_000 ? ` (${SPAN_EN.lt1})` : ` (${span(gap, SPAN_EN)} later)`}`,
  reviewedAt: (time: string) => `reviewed ${time}`,
  startedAt: (time: string) => `started ${time}`,
  reads: 'folder to read:',
  thisSession: 'this session',
  thisSessionIs: (who: string) => `this session is ${who}`,
  emptyTitle: 'Nothing to review yet.',
  emptyWhat: 'agent-debrief checks the answers that other\nClaude Code sessions send to this one with\nSendMessage.',
  emptyStep1: '1. Load agent-debrief in both sessions\n   (the asking one and the answering one).',
  emptyStep2: '2. Ask Claude to send work to the other\n   session with SendMessage. When the answer\n   arrives, type /debrief.\n   (A request under 20 characters is not\n   linked to its answer.)',
  emptyStep3: "3. /debrief run starts a read-only refuter\n   that checks the answer against the\n   answering session's files.",
  emptyMap: 'No exchanges between sessions yet.',
  readyToReview: (n: number) => `${P}${n} answer${n === 1 ? '' : 's'} to review — type /debrief`,
  // The status line under the prompt (round 35): a count only, as the notification; a warning goes after it.
  // Status-line texts (statusToReview, recordFailed, listFailed) carry no plugin name: Claude Code draws it before
  // the line (seen on 2.1.330: "⚠agent-debrief: <text>").
  statusToReview: (n: number) => `${n} answer${n === 1 ? '' : 's'} to review · /debrief`,
  quoted: "Quoted text: the answering session's words.",
  partial: '(partial review)',
  overflow: '(more than 8 claims)',
  confirmed: '✅ Confirmed',
  needsCheck: '❓ Needs checking',
  dismissed: '❌ Dismissed',
  checkYourself: (n: number) => (n > 0 ? `👉 Needs checking: ${n}. Check these yourself.` : '👉 Needs checking: 0.'),
  // map pane (render.ts)
  noMap: 'No map yet. Type /debrief map.',
  mapHead: (time: string) => `agent-debrief · map · updated ${time}`,
  earlier: '(earlier session)',
  notDelivered: '✗ not delivered',
  inferred: 'matched by time only',
  noAnswer: 'no answer yet',
  review: 'review',
  unlinked: (n: number) => `Records not linked: ${n}`,
  // notifications and status line
  reviewDone: (c: { confirmed: number; needsCheck: number; dismissed: number }) => `${P}review done ✅${c.confirmed} ❓${c.needsCheck} ❌${c.dismissed}`,
  reviewFailed: `${P}a review failed`,
  recordFailed: (why: string) => `ledger error (${why})`,
  listFailed: 'could not read the agent list, so subagent calls are blocked',
  // dropped prompts and replaced rows (guards.ts, register.tsx)
  dropReport: `${P}a review finished. See the result with /debrief.`,
  dropUnsure: `${P}a subagent's report was blocked because it could not be checked.`,
  dropWindow: `${P}a report that could not be checked was blocked during a review. Messages you received are in the agent-debrief panel.`,
  rowReplaced: `${P}the refuter's report is in the agent-debrief panel`,
  answerInPanel: `${P}the refuter's answer is in the agent-debrief panel`,
  // refusals the models see (guards, refuter calls)
  noSend: `${P}messages cannot be sent to the refuter`,
  sendFailed: `${P}could not check where this message goes, so it was not sent`,
  pullDeny: `${P}blocked while a review runs`,
  noStop: `${P}the refuter cannot be stopped`,
  toRefuter: `${P}messages to the refuter are not delivered`,
  receiverUnknown: `${P}could not check who receives this`,
  noWake: `${P}a finished refuter cannot be resumed`,
  resumeUnknown: `${P}could not check this resume request`,
  noMention: `${P}the refuter does not read files with @`,
  listUnfiltered: `${P}blocked because the agent list could not be filtered`,
  unchecked: `${P}blocked because it could not be checked`,
  reviewEnded: `${P}the review has ended`,
  subagentUnknown: `${P}blocked because the subagent could not be identified`,
  badTool: `${P}the refuter cannot use this tool`,
  badField: `${P}this call has an input field that is not allowed`,
  outsideRead: (word: string) => `${P}the path is outside the target folder or cannot be read (${word})`,
  outsideFind: (word: string) => `${P}the path is outside the target folder or cannot be found (${word})`,
  dashPattern: `${P}a pattern cannot start with -`,
  pathInPattern: `${P}a pattern cannot hold a path`,
  noPattern: `${P}the pattern is missing`,
  noPath: `${P}the path is missing`,
  limitReached: `${P}the review limit was reached`,
  pathChanged: `${P}the path changed while it was read`,
  searchFailed: `${P}the search failed`,
  searchTimedOut: `${P}the search took too long. Narrow it down`,
  searchUnfinished: `${P}the search did not finish. Narrow it down`,
  tooMany: `${P}too many results. Narrow it down`,
  over100: `${P}more than 100 results. Narrow it down`,
}

type Msgs = typeof EN

const KO: Msgs = {
  human: '사람이 직접 입력해야 합니다',
  usage: '사용법: /debrief [run|map|clean]',
  showFirst: '창에서 대상 폴더를 확인한 뒤 다시 /debrief run',
  version: min => `agent-debrief 는 Claude Code 정식 판 ${min} 이상이 필요합니다. 지금 판은 그보다 오래됐거나, 개발 판이거나, 알 수 없습니다. 그런 판에서는 막기 장치를 확인하지 않았습니다. 그래도 하려면 /debrief run anyway`,
  uncheckedVersion: v => `참고: agent-debrief 는 Claude Code ${v} 에서 아직 확인하지 않았습니다. 막기 장치는 확인한 판의 동작에 기댑니다. 이 판에서 그 동작이 바뀌었다면 검토자 보고가 이 대화에 들어오거나 검토자가 대상 폴더 밖을 읽을 수 있습니다`,
  shown: (done, running, left) => `검토 끝 ${done}개 · 검토 중 ${running}개 · 검토할 답 ${left}개. 브리핑은 agent-debrief 창에 있습니다`,
  runBusy: '다른 /debrief run 이 진행 중입니다',
  runNote: (started, refused, noRoom) => `시작 ${started}개, 거부 ${refused}개, 자리 없음 ${noRoom}개`,
  runResult: (started, refused) => `시작 ${started}개, 거부 ${refused}개`,
  mapOpened: '지도를 열었습니다. agent-debrief 창에 있습니다',
  cleaned: n => `지운 기록 ${n}개`,
  cleanedAll: n => `모두 지웠습니다 (${n}개)`,
  briefTitle: 'agent-debrief 브리핑',
  commandDescription: 'agent-debrief: 다른 세션의 답을 그 세션의 파일로 검토 (run · map · clean)',
  refuterDescription: 'agent-debrief 전용 검토자. 이 플러그인만 실행한다.',
  noBrief: '아직 브리핑이 없습니다. /debrief 를 치세요.',
  paneHead: time => `agent-debrief · 브리핑 · ${time} 갱신`,
  briefHead: (done, running, left, refused) => `검토 끝 ${done}개 · 검토 중 ${running}개 · 검토할 답 ${left}개${refused > 0 ? `\n시작하지 않는 답 ${refused}개` : ''}`,
  toReviewHead: '검토할 답',
  runHint: '/debrief run 은 ▶ 줄을 검토합니다 (5개까지).\n· 줄은 다음 run 을 기다립니다.',
  refusedHead: '시작하지 않는 답',
  reviewingHead: '검토 중',
  resultsHead: '결과',
  askedAt: time => `부탁 ${time}`,
  answeredAt: (time, gap) => `답 ${time}${gap === null ? '' : gap < 60_000 ? ` (${SPAN_KO.lt1})` : ` (${span(gap, SPAN_KO)} 뒤)`}`,
  reviewedAt: time => `검토 ${time}`,
  startedAt: time => `시작 ${time}`,
  reads: '읽을 폴더:',
  thisSession: '이 세션',
  thisSessionIs: who => `이 세션은 ${who}`,
  emptyTitle: '아직 검토할 답이 없습니다.',
  emptyWhat: 'agent-debrief 는 다른 Claude Code 세션이\nSendMessage 로 이 세션에 보낸 답을\n확인합니다.',
  emptyStep1: '1. 두 세션 모두에 agent-debrief 를 켭니다\n   (부탁하는 쪽과 답하는 쪽).',
  emptyStep2: '2. Claude 에게 SendMessage 로 다른 세션에\n   일을 부탁하게 합니다.\n   답이 오면 /debrief 를 칩니다.\n   (20자 미만 부탁은 답과 이어지지\n   않습니다.)',
  emptyStep3: '3. /debrief run 이 읽기 전용 검토자를\n   시작해 답을 답한 세션의 파일과\n   대조합니다.',
  emptyMap: '아직 세션끼리 주고받은 기록이 없습니다.',
  readyToReview: n => `${P}검토할 답 ${n}개 — /debrief 를 치세요`,
  statusToReview: n => `검토할 답 ${n}개 · /debrief`,
  quoted: '따옴표 안은 답한 세션의 말입니다.',
  partial: '(부분 검토)',
  overflow: '(주장 8개 넘음)',
  confirmed: '✅ 확인됨',
  needsCheck: '❓ 추가 확인 필요',
  dismissed: '❌ 기각',
  checkYourself: n => (n > 0 ? `👉 추가 확인 필요 ${n}건: 직접 확인하세요.` : '👉 추가 확인 필요 0건.'),
  noMap: '아직 지도가 없습니다. /debrief map 을 치세요.',
  mapHead: time => `agent-debrief · 협업 지도 · ${time} 갱신`,
  earlier: '(이전)',
  notDelivered: '✗ 전달 안 됨',
  inferred: '시각으로만 짝지음',
  noAnswer: '아직 답 없음',
  review: '검토',
  unlinked: n => `연결 안 된 기록 ${n}개`,
  reviewDone: c => `${P}검토 끝 ✅${c.confirmed} ❓${c.needsCheck} ❌${c.dismissed}`,
  reviewFailed: `${P}검토 1건이 실패했습니다`,
  recordFailed: why => `기록 실패 — ${why}`,
  listFailed: '에이전트 목록을 읽지 못해 하위 에이전트 호출을 막습니다',
  dropReport: `${P}검토 1건이 끝났습니다. /debrief 로 결과를 보세요.`,
  dropUnsure: `${P}하위 에이전트 보고를 확인하지 못해 막았습니다.`,
  dropWindow: `${P}검토 중이라 확인되지 않은 보고를 막았습니다. 받은 메시지는 agent-debrief 창에 있습니다.`,
  rowReplaced: `${P}검토자 보고는 agent-debrief 창에 있습니다`,
  answerInPanel: `${P}검토자의 답은 agent-debrief 창에 있습니다`,
  noSend: `${P}검토자에게는 메시지를 보낼 수 없습니다`,
  sendFailed: `${P}보내기 확인에 실패해 보내지 않았습니다`,
  pullDeny: `${P}검토 중에는 막습니다`,
  noStop: `${P}검토자는 멈출 수 없습니다`,
  toRefuter: `${P}검토자에게 온 메시지는 전달하지 않습니다`,
  receiverUnknown: `${P}받는 쪽을 확인하지 못했습니다`,
  noWake: `${P}끝난 검토자는 다시 깨울 수 없습니다`,
  resumeUnknown: `${P}이어 하기를 확인하지 못했습니다`,
  noMention: `${P}검토자는 @ 로 파일을 읽지 않습니다`,
  listUnfiltered: `${P}에이전트 목록을 거르지 못해 막았습니다`,
  unchecked: `${P}확인하지 못해 막았습니다`,
  reviewEnded: `${P}검토가 끝났습니다`,
  subagentUnknown: `${P}하위 에이전트를 확인하지 못해 막았습니다`,
  badTool: `${P}검토자는 이 도구를 쓸 수 없습니다`,
  badField: `${P}허용되지 않은 입력 칸이 있습니다`,
  outsideRead: word => `${P}대상 폴더 밖이거나 읽을 수 없는 경로입니다 (${word})`,
  outsideFind: word => `${P}대상 폴더 밖이거나 찾을 수 없는 경로입니다 (${word})`,
  dashPattern: `${P}- 로 시작하는 패턴은 쓸 수 없습니다`,
  pathInPattern: `${P}패턴에 경로를 담을 수 없습니다`,
  noPattern: `${P}패턴이 없습니다`,
  noPath: `${P}path 가 없습니다`,
  limitReached: `${P}검토 상한 도달`,
  pathChanged: `${P}읽는 동안 경로가 바뀌었습니다`,
  searchFailed: `${P}검색이 실패했습니다`,
  searchTimedOut: `${P}검색 시간이 넘었습니다. 범위를 좁히세요`,
  searchUnfinished: `${P}검색이 끝나지 않았습니다. 범위를 좁히세요`,
  tooMany: `${P}결과가 너무 많습니다. 범위를 좁히세요`,
  over100: `${P}결과가 100개를 넘습니다. 범위를 좁히세요`,
}

export const MESSAGES: Readonly<Record<Lang, Msgs>> = { en: EN, ko: KO }

type Plain = { [K in keyof Msgs]: Msgs[K] extends string ? K : never }[keyof Msgs]
type Fn = Exclude<keyof Msgs, Plain>

/** A fixed text in the current language. */
export function t(key: Plain): string {
  return MESSAGES[current][key] as string
}

/** A text with values in the current language. */
export function tf<K extends Fn>(key: K, ...args: Parameters<Msgs[K]>): string {
  return (MESSAGES[current][key] as (...a: Parameters<Msgs[K]>) => string)(...args)
}

/**
 * Codes stored in the ledger and in $.state, in their stored (Korean) spelling, with the English
 * label. `label` shows a code in the current language; text that is not a code (a folder name,
 * the refuter's own words) is returned as it is.
 */
export const CODE_LABELS = {
  // review status and candidate notes (views.ts, command.ts)
  '검토 끝': 'reviewed',
  '검토 끝 (그 뒤 새 답 있음)': 'reviewed, then a new answer',
  '검토 중': 'reviewing',
  '검토 중…': 'reviewing…',
  '시간 지남 (실패)': 'timed out (failed)',
  실패: 'failed',
  '보여 준 뒤 바뀜': 'changed after it was shown',
  '자리 없음': 'over the limit',
  '시작 실패': 'could not start',
  '(폴더 모름)': '(folder unknown)',
  // target-folder refusals (paths.ts TargetRefusal)
  '실제 경로 없음': 'folder not found',
  '금지 이름': 'forbidden name',
  '드라이브 맨 위': 'drive root',
  '홈 폴더': 'home folder',
  '@ 있음': 'path contains @',
  '이상한 글자': 'unusual characters in the path',
  '홈들의 부모': 'folder that holds home folders',
  '부탁한 쪽과 겹침': "overlaps the asking session's folder",
  '폴더 모름': 'folder unknown',
  '폴더가 바뀜': 'folder changed',
  '시스템 폴더': 'system folder',
  // the folder or one above it is a link, or did not answer (run.ts resolveTarget)
  '링크 확인 실패': 'link check failed',
  // guard words (guard.ts GuardWord, paths.ts Reason)
  도구: 'tool',
  '입력 칸': 'input field',
  상한: 'limit',
  철자: 'malformed path',
  '폴더 밖': 'outside the folder',
  링크: 'link',
  '너무 깊음': 'too deep',
  패턴: 'pattern',
  '결과 많음': 'too many results',
  '검색 실패': 'search failed',
  '확인 실패': 'check failed',
  네트워크: 'network',
  '상대 경로': 'relative path',
  // verdict fields (result.ts)
  '근거 없음': 'no evidence',
  '검토 결과 형식 오류': 'review result in the wrong format',
  // what could not be saved (warnOnce callers)
  '보내기 기록': 'sent message',
  '전달 결과 기록': 'delivery result',
  '정리 실패': 'cleanup',
  '받기 기록': 'received message',
  '기록부의 검토자 id 읽기': 'reading refuter ids',
  '검토자 id 기록': 'saving refuter ids',
} as const satisfies Record<string, string>

/** A code the plugin stores and later draws: tsc refuses a stored literal that has no label here. */
export type LabelCode = keyof typeof CODE_LABELS

const LAST_RUN = '지난 run: '
const CLAIM = /^\(주장 #(\d+)\)$/

/** A stored code in the current language; anything else unchanged. */
export function label(code: string): string {
  if (current === 'ko') return code
  if (code.startsWith(LAST_RUN)) return `last run: ${label(code.slice(LAST_RUN.length))}`
  const claim = CLAIM.exec(code)
  if (claim) return `(claim #${claim[1]})`
  // Own keys only: a word such as `constructor` is not a code.
  return Object.hasOwn(CODE_LABELS, code) ? CODE_LABELS[code as LabelCode] : code
}
