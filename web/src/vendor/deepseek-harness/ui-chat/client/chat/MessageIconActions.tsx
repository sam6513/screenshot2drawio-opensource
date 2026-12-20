/**
 * Adapted from `packages/client/ui-chat/src/client/chat/MessageIconActions.tsx`
 * (DeepSeek Harness, MIT). Copy and custom tail actions row for user and assistant messages.
 */
import { type ReactNode } from 'react'
import {
  IconCheckOutlineRegular, IconCopyOutlineRegular, Tooltip, useClipboardCopy,
} from '../../../ui-primitives/client/index.ts'
import type { Translate } from '../../../ui-slots/client.ts'
import { formatMessageClock } from './message-chrome.ts'
import { useCalendarDay } from './use-calendar-day.ts'
import css from './MessageIconActions.module.css'

export interface MessageIconActionsProps {
  text: string
  time?: number | undefined
  clock: 'start' | 'end'
  className?: string | undefined
  extraActions?: ReactNode
  usageAction?: ReactNode
  t: Translate<'copy' | 'copied' | 'clock.md' | 'clock.ymd'>
}

export function MessageIconActions({
  text, time, clock, className, extraActions, usageAction, t,
}: MessageIconActionsProps) {
  const day = useCalendarDay()
  const { copied, onCopy } = useClipboardCopy(text)
  const clockEl = time === undefined ? null : (
    <span className={clock === 'start' ? css.timeStart : css.timeEnd}>
      {formatMessageClock(time, t, day)}
    </span>
  )
  return (
    <div className={className === undefined ? css.actions : `${css.actions} ${className}`} data-clock={clock}>
      {clock === 'start' ? clockEl : null}
      <Tooltip label={copied ? t('copied') : t('copy')} side="bottom">
        <button type="button" className={css.action} aria-label={copied ? t('copied') : t('copy')} onClick={onCopy}>
          {copied ? <IconCheckOutlineRegular /> : <IconCopyOutlineRegular />}
        </button>
      </Tooltip>
      {extraActions}
      {clock === 'end'
        ? <span className={css.endInfo}>{usageAction}{clockEl}</span>
        : usageAction}
    </div>
  )
}
