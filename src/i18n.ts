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

const EN = {
  // /debrief replies (command.ts)
  human: 'A person must type this command',
  usage: 'Usage: /debrief [run|map|clean]',
  showFirst: 'Check the target folders in the panel, then type /debrief run again',
  version: 'agent-debrief has not been tested on this Claude Code version (keeping the refuter\'s report out of the conversation, approving its reads in the target folder). To go ahead anyway: /debrief run anyway',
  shown: (done: number, running: number, left: number) => `Reviewed ${done} · reviewing ${running} · to review ${left}. The brief is in the agent-debrief panel`,
  runBusy: 'Another /debrief run is in progress',
  runNote: (started: number, refused: number, noRoom: number) => `Started ${started}, refused ${refused}, over the limit ${noRoom}`,
  runResult: (started: number, refused: number) => `Started ${started}, refused ${refused}`,
  mapOpened: (sessions: number) => `Map opened (sessions: ${sessions})`,
  cleaned: (n: number) => `Removed records: ${n}`,
  cleanedAll: (n: number) => `Removed everything (records: ${n})`,
  briefTitle: 'agent-debrief brief',
  commandDescription: "agent-debrief: check other sessions' answers against their own files (run · map · clean)",
  refuterDescription: 'Refuter for agent-debrief. Only this plugin runs it.',
  // brief pane (render.ts)
  noBrief: 'No brief yet. Type /debrief.',
  briefHead: (done: number, running: number, left: number) => `agent-debrief · reviewed ${done} · reviewing ${running} · to review ${left}`,
  candidatesHead: 'Exchanges that can be reviewed (the folder the refuter will read):',
  notStarted: "won't start",
  quoted: 'Quoted text is the answering session\'s own words.',
  partial: '(partial review)',
  overflow: '(more than 8 claims)',
  confirmed: '✅ Confirmed',
  needsCheck: '❓ Needs checking',
  dismissed: '❌ Dismissed',
  checkYourself: (n: number) => (n > 0 ? `👉 Needs checking: ${n}. Check these yourself.` : '👉 Needs checking: 0.'),
  // map pane (render.ts)
  noMap: 'No map yet. Type /debrief map.',
  mapHead: (sessions: number) => `agent-debrief · map · sessions: ${sessions}`,
  earlier: '(earlier session) ',
  asked: 'asked',
  notDelivered: '⏸ not delivered',
  answered: 'answered',
  inferred: ' (inferred)',
  noAnswer: 'no answer',
  review: 'review',
  unlinked: (n: number) => `Records not linked: ${n}`,
  // notifications and status line
  reviewDone: (c: { confirmed: number; needsCheck: number; dismissed: number }) => `${P}review done ✅${c.confirmed} ❓${c.needsCheck} ❌${c.dismissed}`,
  reviewFailed: `${P}a review failed`,
  recordFailed: (why: string) => `${P}ledger error (${why})`,
  listFailed: `${P}could not read the agent list, so subagent calls are blocked`,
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
  version: '이 Claude Code 버전에서는 검토자 보고 막기와 대신 허락을 확인하지 않았습니다. 그래도 하려면 /debrief run anyway',
  shown: (done, running, left) => `검토 끝 ${done}묶음 · 검토 중 ${running} · 남은 것 ${left}. 브리핑은 agent-debrief 창에 있습니다`,
  runBusy: '다른 /debrief run 이 진행 중입니다',
  runNote: (started, refused, noRoom) => `시작 ${started}개, 거부 ${refused}개, 자리 없음 ${noRoom}개`,
  runResult: (started, refused) => `시작 ${started}개, 거부 ${refused}개`,
  mapOpened: sessions => `지도를 열었습니다 (세션 ${sessions}개)`,
  cleaned: n => `지운 기록 ${n}개`,
  cleanedAll: n => `모두 지웠습니다 (${n}개)`,
  briefTitle: 'agent-debrief 브리핑',
  commandDescription: 'agent-debrief: 받은 답의 반박 검토 브리핑 (run · map · clean)',
  refuterDescription: 'agent-debrief 전용 검토자. 이 플러그인만 실행한다.',
  noBrief: '아직 브리핑이 없습니다. /debrief 를 치세요.',
  briefHead: (done, running, left) => `agent-debrief · 검토 끝 ${done}묶음 · 검토 중 ${running} · 남은 것 ${left}`,
  candidatesHead: '검토할 수 있는 묶음 (읽게 될 폴더):',
  notStarted: '시작 안 함',
  quoted: '따옴표 안은 답한 세션의 말입니다.',
  partial: '(부분 검토)',
  overflow: '(주장 8개 넘음)',
  confirmed: '✅ 확인됨',
  needsCheck: '❓ 추가 확인 필요',
  dismissed: '❌ 기각',
  checkYourself: n => (n > 0 ? `👉 추가 확인 필요 ${n}건: 직접 확인할 항목입니다.` : '👉 추가 확인 필요 0건.'),
  noMap: '아직 지도가 없습니다. /debrief map 을 치세요.',
  mapHead: sessions => `agent-debrief · 협업 지도 · 세션 ${sessions}개`,
  earlier: '(이전) ',
  asked: '부탁',
  notDelivered: '⏸ 전달 안 됨',
  answered: '답',
  inferred: ' (추정)',
  noAnswer: '답 없음',
  review: '검토',
  unlinked: n => `연결 안 된 기록 ${n}개`,
  reviewDone: c => `${P}검토 끝 ✅${c.confirmed} ❓${c.needsCheck} ❌${c.dismissed}`,
  reviewFailed: `${P}검토 1건이 실패했습니다`,
  recordFailed: why => `${P}기록 실패 — ${why}`,
  listFailed: `${P}에이전트 목록을 읽지 못해 하위 에이전트 호출을 막습니다`,
  dropReport: `${P}검토 1건이 끝났습니다. /debrief 로 결과를 보세요.`,
  dropUnsure: `${P}하위 에이전트 보고를 확인하지 못해 막았습니다.`,
  dropWindow: `${P}검토 중이라 확인되지 않은 보고를 막았습니다. 받은 메시지는 /debrief 창에 있습니다.`,
  rowReplaced: `${P}검토자 보고는 /debrief 창에 있습니다`,
  answerInPanel: `${P}검토자의 답은 /debrief 창에 있습니다`,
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
  '검토 끝 (그 뒤 새 답 있음)': 'reviewed (a newer answer arrived since)',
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
  // guard words (guard.ts GuardWord, paths.ts Reason)
  도구: 'tool',
  '입력 칸': 'input field',
  상한: 'limit',
  철자: 'malformed path',
  '폴더 밖': 'outside the folder',
  링크: 'link',
  패턴: 'pattern',
  '결과 많음': 'too many results',
  '검색 실패': 'search failed',
  '확인 실패': 'check failed',
  네트워크: 'network',
  '상대 경로': 'relative path',
  // verdict fields (result.ts)
  '근거 없음': 'no evidence',
  '검토 결과 형식 오류': 'the review result was in the wrong format',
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
