// ① Recording (DESIGN.md §①): never changes or hides a message, and computes no bundle.
// A recording failure never stops the message: it leaves one status warning.
import type { EngineInterface, SessionReceiveInput, SessionSendInput, SessionSendResult } from 'claude-code'

import { type MsgEntry, msgKey, randomId } from '../ledger/entries'
import { prune } from '../ledger/prune'
import { storeDelete, storeGet, storeKeys, storeSet, warnOnce } from '../ledger/store'
import { LIMITS, normalize, pathField, shortField } from '../ledger/text'

type $ = EngineInterface

/** The sent entry, written before next(e) (the receiver records while the send is queued). */
export async function writeSent($: $, e: SessionSendInput): Promise<{ key: string; entry: MsgEntry } | null> {
  try {
    const session = shortField(await $.session.id(), LIMITS.session)
    const at = await $.clock.now()
    const key = msgKey(session, at)
    const { text, truncated } = normalize(e.text, LIMITS.sent)
    const entry: MsgEntry = {
      id: randomId(12),
      at,
      kind: 'sent',
      session,
      cwd: pathField(await $.session.root()),
      toName: shortField(e.to, LIMITS.toName),
      text,
      truncated,
    }
    await storeSet($, key, entry)
    return { key, entry }
  } catch {
    warnOnce($, '보내기 기록')
    return null
  }
}

/** Adds the delivery result to the sent entry; runs after the hook has answered. */
export function finishSent($: $, written: { key: string; entry: MsgEntry } | null, result: SessionSendResult): void {
  void (async () => {
    if (written) {
      try {
        const delivery: MsgEntry['delivery'] = { isDelivered: result.isDelivered === true }
        if (result.isDelivered === false) delivery.reason = shortField(result.reason, LIMITS.deliveryReason)
        await storeSet($, written.key, { ...written.entry, delivery })
      } catch {
        warnOnce($, '전달 결과 기록')
      }
    }
    try {
      await prune($, await $.clock.now())
    } catch {
      warnOnce($, '정리 실패')
    }
  })()
}

const ENVELOPE = '<cross-session-message '

/** Whether a delivery is one this plugin records (§①: main conversation, peer kinds, the envelope). */
export function isRecordedReceive(e: SessionReceiveInput): boolean {
  if (e.agentId !== undefined) return false
  const kind = e.origin.kind
  if (kind !== 'peer' && kind !== 'peer-send-message') return false
  return typeof e.text === 'string' && e.text.trimStart().startsWith(ENVELOPE)
}

/** The received entry; `at` is taken when the delivery arrived. */
export function writeReceivedLater($: $, e: SessionReceiveInput, at: number): void {
  void (async () => {
    try {
      const session = shortField(await $.session.id(), LIMITS.session)
      const { text, truncated } = normalize(e.text, LIMITS.received)
      const entry: MsgEntry = {
        id: randomId(12),
        at,
        kind: 'received',
        session,
        cwd: pathField(await $.session.root()),
        text,
        truncated,
      }
      await storeSet($, msgKey(session, at), entry)
    } catch {
      warnOnce($, '받기 기록')
    }
    try {
      await prune($, await $.clock.now())
    } catch {
      warnOnce($, '정리 실패')
    }
  })()
}
