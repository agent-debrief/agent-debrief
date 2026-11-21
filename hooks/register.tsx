import type { Register } from 'claude-code'

import { onCommand, readyNotice, refreshViews } from '../src/brief/command'
import { type Block, type Tone, briefTree, mapBlocks, markDrawn, readBrief, readMap } from '../src/brief/render'
import { BRIEF_PANE, MAP_PANE } from '../src/config'
import { prune } from '../src/ledger/prune'
import {
  agentMessageId,
  filterListAgents,
  noteMainTurnEnd,
  noteMainTurnStart,
  onAgentSpawn,
  onPromptAttachment,
  onPromptMention,
  onPromptSubmit,
  onPromptSubmitFailed,
  onSessionReceive,
  onSessionSend,
  refStore,
  rewriteRow,
  shieldToolCall,
  shieldToolCallFromCopies,
  textHitsRefuter,
} from '../src/shield/guards'
import { turn } from '../src/shield/window'
import { identify, identifyInHandler, tick } from '../src/verify/identity'
import { refusalText, refuterToolCall, refuterToolCheck } from '../src/verify/refuter-call'
import { REFUTER_SPEC, failedNotice, notify, notifyText, takeResult } from '../src/verify/run'
import { checkSession, ensureLoaded, loadLedgerIds, mem, persist } from '../src/verify/state'
import { setLang, t } from '../src/i18n'

// Entry point: wires the hooks in src/ together and holds no logic of its own (docs/STRUCTURE.md).

/** Each line tone as Text props: theme keys, so the panes follow the person's light or dark theme. */
const TONE: Record<Tone, Record<string, unknown>> = {
  title: { weight: 'bold', color: 'claude' },
  head: { weight: 'bold' },
  text: {},
  dim: { dimColor: true },
  run: { weight: 'bold', color: 'suggestion' },
  ok: { color: 'success' },
  warn: { color: 'warning' },
  bad: { color: 'error' },
}

/** The blocks of a pane as a tree: a card is a rounded box, the rest plain rows. */
function drawBlocks(ui: { Box: any; Text: any }, blocks: Block[]) {
  const { Box, Text } = ui
  return (
    <Box flexDirection="column">
      {blocks.map(b => {
        const rows = b.lines.map(l => <Text {...TONE[l.tone]}>{l.text === '' ? ' ' : l.text}</Text>)
        return b.card ? (
          <Box flexDirection="column" borderStyle="round" borderColor="subtle" paddingX={1} marginTop={1}>
            {rows}
          </Box>
        ) : (
          <Box flexDirection="column">{rows}</Box>
        )
      })}
    </Box>
  )
}
export const register: Register = (on, options) => {
  // The shown language: the `language` option (a /config row; a change reloads this module).
  setLang(options?.language)
  on('session.start', async ($, e, next) => {
    await ensureLoaded($)
    await checkSession($)
    await loadLedgerIds($)
    await $.command.register({ name: 'debrief', description: t('commandDescription') })
    await $.agent.register({ ...REFUTER_SPEC, tools: [...REFUTER_SPEC.tools] })
    await tick($)
    await prune($, await $.clock.now()).catch(() => {})
    await refreshViews($)
    // The status line's count for answers already waiting (a resumed session); shown there, they count as notified.
    void readyNotice($, { as: 'shown' })
    return next(e)
  })

  // ① recording, and the refuter shield on sends
  on('session.send', ($, e, next) => onSessionSend($, e as never, next as never) as never).catch(($, e, next) =>
    next.called ? next(e) : { isDelivered: false, reason: t('sendFailed') },
  )
  on('session.receive', ($, e, next) => onSessionReceive($, e as never, next as never) as never).catch(($, e, next) =>
    next.called ? next(e) : e.agentId !== undefined ? { consumed: t('receiverUnknown') } : next(e),
  )

  // ③ the refuter: hidden from the model's list, its calls guarded, its resumption refused
  on('agent.offer', { agent: 'agent-debrief:refuter' }, () => ({ isOffered: false })).catch(($, e, next) =>
    next.called ? next(e) : { isOffered: false },
  )
  on('agent.spawn', ($, e, next) => onAgentSpawn($, e as never, next as never) as never).catch(($, e, next) =>
    next.called ? next(e) : e.resume ? { deny: t('resumeUnknown') } : next(e),
  )

  on('tool.call', async ($, e, next) => {
    const who = await identify($, e.agentId)
    if (who.kind === 'refuter') return refuterToolCall($, e as never, next as never, who.reviewId)
    if (who.kind === 'refuter-ended' || who.kind === 'unknown') return { deny: refusalText(who.kind) }
    const refusal = await shieldToolCall($, e as never)
    if (refusal) return { deny: refusal }
    if (String(e.tool) === 'ListAgents') {
      if (!mem.loaded && !(await ensureLoaded($))) return { deny: t('listUnfiltered') }
      if (e.agentId === undefined && typeof e.tool_use_id === 'string') {
        mem.listAgentsIds = [...mem.listAgentsIds, e.tool_use_id].slice(-50)
      }
      const ran = await next(e)
      if (ran.deny !== undefined || ran.isError) return ran
      refStore.persist = () => persist($, ['refuterIds'])
      return { result: filterListAgents(ran.result) } as never
    }
    return next(e)
  }).catch(async ($, e, next) => {
    try {
      const who = await identifyInHandler($, e.agentId)
      if (who.kind !== 'main' && who.kind !== 'other') return { deny: refusalText(who.kind === 'refuter' ? 'refuter-ended' : who.kind) }
    } catch {
      if (e.agentId !== undefined) return { deny: refusalText('unknown') }
    }
    try {
      const now = await $.clock.now().catch(() => Date.now())
      const refusal = shieldToolCallFromCopies(e as never, now)
      if (refusal) return { deny: refusal }
    } catch {
      return { deny: t('unchecked') }
    }
    // A ListAgents result could not be filtered: it is refused rather than passed whole.
    if (String(e.tool) === 'ListAgents') return { deny: t('listUnfiltered') }
    return next(e)
  })

  on('tool.check', ($, e, next) => refuterToolCheck($, e as never, next as never) as never).catch(() => ({ decision: 'deny' }))

  // the main conversation: refuter reports dropped, rows that name a refuter rewritten
  on('prompt.submit', ($, e, next) => onPromptSubmit($, e as never, next as never) as never).catch(async ($, e, next) => {
    if (next.called) return next(e)
    const now = await $.clock.now().catch(() => Date.now())
    return onPromptSubmitFailed(e as never, now) === 'drop' ? { drop: t('dropUnsure') } : next(e)
  })

  on('session.append', async ($, e, next) => {
    if (e.agentId !== undefined) return next(e)
    const loaded = await ensureLoaded($)
    const content = rewriteRow(e as never, !loaded)
    return content ? next({ ...e, message: { ...e.message, content } } as never) : next(e)
  }).catch(($, e, next) => {
    if (next.called) return next(e)
    if (e.agentId !== undefined) return next(e)
    const content = rewriteRow(e as never, true)
    return content ? next({ ...e, message: { ...e.message, content } } as never) : next(e)
  })

  on('prompt.mention', ($, e, next) => onPromptMention($, e as never, next as never) as never).catch(($, e, next) =>
    next.called ? next(e) : e.agentId ? { deny: t('noMention') } : next(e),
  )
  on('prompt.attachment', ($, e, next) => onPromptAttachment($, e as never, next as never) as never).catch(($, e, next) => {
    if (next.called) return next(e)
    if (e.agentId) return { text: null }
    const text = typeof e.text === 'string' ? e.text : ''
    return textHitsRefuter(text) || agentMessageId(text) !== null ? { text: null } : next(e)
  })

  // turns: the main turn is watched for the review window; a refuter's end carries its result
  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) noteMainTurnStart(await $.clock.now().catch(() => Date.now()), turn)
    return next(e)
  })
  on('turn.complete', async ($, e, next) => {
    const out = await next(e)
    if (e.agentId === undefined) {
      noteMainTurnEnd(await $.clock.now().catch(() => Date.now()))
      // Answers that came in during the turn: a count-only notification, after the turn has its result.
      void readyNotice($)
      return out
    }
    try {
      await ensureLoaded($)
      const done = await takeResult($, { agentId: e.agentId, text: typeof e.answer === 'string' ? e.answer : '', reason: e.reason })
      if (done) {
        await notify($, done.failed ? failedNotice() : notifyText(done.counts))
        await refreshViews($)
        // A failed review is to review again: the status line's count follows (quietly: never a notification).
        void readyNotice($, { as: 'quiet' })
      }
    } catch {
      // The review stays as it was; its time limit turns it into failed.
    }
    // A refuter's own answer is shown beneath its row: a fixed line stands in for it.
    const isRefuter = mem.refuterIds.some(r => r.id === e.agentId) || Object.values(mem.reviews).some(r => r.agentId === e.agentId)
    return isRefuter ? { ...out, text: t('answerInPanel') } : out
  })

  // /debrief and its panes
  on('command.run', { command: 'debrief' }, async ($, e) => onCommand($, e as never))
  on('ui.render', { component: 'Pane', requestId: BRIEF_PANE }, async ($, e) => {
    const { blocks, drawnListId } = briefTree(await readBrief($))
    const tree = drawBlocks($.ui.resolve(e) as never, blocks)
    // The run list counts as drawn only once its rows are in the tree this hook hands back, and not when the pane
    // is seated as a `widget` (2.1.325: the small form of a minimized pane, not read as a list).
    if (drawnListId && String((e.props as { placement?: unknown }).placement) !== 'widget') markDrawn(drawnListId, e.surface)
    return tree
  })
  on('ui.render', { component: 'Pane', requestId: MAP_PANE }, async ($, e) => {
    return drawBlocks($.ui.resolve(e) as never, mapBlocks(await readMap($)))
  })

}
