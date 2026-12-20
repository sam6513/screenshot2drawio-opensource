/**
 * Adapted from `packages/client/ui-chat/src/client/chat/TurnProcessNodeView.tsx`
 * (DeepSeek Harness, MIT, commit 841f76d3c51966375ebed9b25512ebce4ac02079).
 * Settled Turn duration and process disclosure above its content.
 */
import { memo } from 'react'
import { IconChevronDownOutlineRegular } from '../../../ui-primitives/client/index.ts'
import type { Translate } from '../../../ui-slots/client.ts'
import { formatRunDuration } from './message-chrome.ts'
import a11yCss from './accessibility.module.css'
import css from './TurnProcessNodeView.module.css'

export interface TurnProcessBarProps {
  readonly turn?: number
  readonly status: 'done' | 'error'
  readonly elapsedMs?: number
  readonly hasSteps: boolean
  readonly toolCallCount?: number
  readonly messageCount?: number
  readonly open: boolean
  readonly onToggle: () => void
  readonly t: Translate<
    | 'message.turnProcess.failed'
    | 'message.turnProcess.worked'
    | 'message.turnProcess.took'
    | 'duration.secondUnit'
    | 'duration.minuteUnit'
    | 'duration.hourUnit'
  >
}

export const TurnProcessBar = memo(function TurnProcessBar({
  turn = 1,
  status,
  elapsedMs,
  hasSteps,
  toolCallCount = 0,
  messageCount = 0,
  open,
  onToggle,
  t,
}: TurnProcessBarProps) {
  const canCollapse = status === 'done' && hasSteps
  const effectiveOpen = !canCollapse || open
  const duration = status === 'done' && elapsedMs !== undefined
    ? formatRunDuration(Math.max(1000, elapsedMs), t)
    : undefined
  const label = status === 'error'
    ? t('message.turnProcess.failed')
    : duration === undefined
      ? t('message.turnProcess.worked')
      : t('message.turnProcess.took')
  const announcement = status === 'error'
    ? t('message.turnProcess.failed')
    : t('message.turnProcess.worked')

  return (
    <>
      <span className={a11yCss.visuallyHidden} role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </span>
      <button
        type="button"
        className={css.root}
        data-open={effectiveOpen || undefined}
        data-turn-process={turn}
        data-turn-process-messages={messageCount}
        data-turn-process-tool-calls={toolCallCount}
        data-turn-process-subagents={0}
        disabled={!canCollapse}
        aria-expanded={hasSteps ? effectiveOpen : undefined}
        onClick={(event) => {
          event.currentTarget.focus()
          onToggle()
        }}
      >
        <span className={css.label}>
          {label}
          {duration?.map((part, index) => (
            <span key={index} className={part.numeric ? css.durationNumber : undefined}>{part.text}</span>
          ))}
        </span>
        {canCollapse && <IconChevronDownOutlineRegular className={css.chevron} />}
      </button>
    </>
  )
})
