/**
 * Adapted from `packages/client/ui-chat/src/client/chat/RunningStatus.tsx`
 * (DeepSeek Harness, MIT, commit 841f76d3c51966375ebed9b25512ebce4ac02079).
 * Running Turn clock isolated from the transcript's render cycle.
 */
import { memo, useEffect, useState } from 'react'
import { TextShimmer } from '../../../ui-primitives/client/index.ts'
import type { Translate } from '../../../ui-slots/client.ts'
import { formatRunDuration, LIVE_RUN_CLOCK_INTERVAL_MS } from './message-chrome.ts'
import { RunningWhaleTail } from './RunningWhaleTail.tsx'
import a11yCss from './accessibility.module.css'
import css from './ChatView.module.css'

export interface RunningStatusProps {
  readonly elapsedMs?: number
  /** Freeze the shown duration while the Client cannot observe the Session. */
  readonly paused?: boolean
  /** Keep the slot without showing or announcing the status. */
  readonly holding?: boolean
  readonly t: Translate<
    | 'chat.deepDiving'
    | 'chat.deepDivingFor'
    | 'duration.secondUnit'
    | 'duration.minuteUnit'
    | 'duration.hourUnit'
  >
}

export const RunningStatus = memo(function RunningStatus({
  elapsedMs,
  paused = false,
  holding = false,
  t,
}: RunningStatusProps) {
  const [anchor, setAnchor] = useState(() => ({ baseMs: elapsedMs ?? 0, at: Date.now() }))
  const [now, setNow] = useState(Date.now)

  useEffect(() => {
    const current = Date.now()
    setAnchor({ baseMs: elapsedMs ?? 0, at: current })
    setNow(current)
  }, [elapsedMs])

  useEffect(() => {
    if (elapsedMs === undefined || paused || holding) return
    setNow(Date.now())
    const timer = setInterval(() => { setNow(Date.now()) }, LIVE_RUN_CLOCK_INTERVAL_MS)
    return () => { clearInterval(timer) }
  }, [elapsedMs, paused, holding])

  const liveElapsed = elapsedMs === undefined
    ? undefined
    : anchor.baseMs + (paused ? 0 : Math.max(0, now - anchor.at))

  const label = liveElapsed === undefined
    ? t('chat.deepDiving')
    : t('chat.deepDivingFor', {
      duration: formatRunDuration(Math.max(1000, liveElapsed), t).map(part => part.text).join(''),
    })

  return (
    <div className={css.running} data-chat-running="" data-holding={holding ? '' : undefined} aria-hidden={holding || undefined}>
      {holding ? null : (
        <span className={a11yCss.visuallyHidden} role="status" aria-live="polite" aria-atomic="true">
          {t('chat.deepDiving')}
        </span>
      )}
      <span className={css.runningDivider} aria-hidden="true" />
      <span className={css.runningContent}>
        <RunningWhaleTail />
        <TextShimmer active={!holding && !paused} className={css.runningText}>
          {label}
        </TextShimmer>
      </span>
    </div>
  )
})
