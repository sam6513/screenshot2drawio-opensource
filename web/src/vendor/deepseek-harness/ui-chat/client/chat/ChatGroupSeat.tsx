/**
 * Adapted from `packages/client/ui-chat/src/client/chat/ChatGroupSeat.tsx`
 * (DeepSeek Harness, MIT, commit 841f76d3c51966375ebed9b25512ebce4ac02079).
 * Stable process container; display policy changes visibility, never member parents.
 */
import { memo, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import {
  IconAgentPresetOutlineRegular,
  IconApiOutlineRegular,
  IconBrowseOutlineRegular,
  IconChevronDownOutlineRegular,
  IconChevronUpOutlineRegular,
  IconCodeOutlineRegular,
  IconContextInjectionOutlineRegular,
  IconEditOutlineRegular,
  IconGlobeOutlineRegular,
  IconPlanOutlineRegular,
  IconQuestionOutlineRegular,
  IconSearchOutlineRegular,
  IconSparkleRegular,
  IconThinkOutlineRegular,
  TextShimmer,
} from '../../../ui-primitives/client/index.ts'
import type { Translate } from '../../../ui-slots/client.ts'
import type { ProcessActivity, ProcessActivitySummary, RunningProcessActivity } from '../contract/process-groups.ts'
import type { ChatKey } from '../locale.ts'
import { processTitle, thinkingTitle } from './step-process.ts'
import css from './ChatGroupSeat.module.css'

const PROCESS_TITLE_MINIMUM_MS = 150

type ProcessTitleActivity = ProcessActivity | 'thinking'

interface LiveProcessTitle {
  readonly activity: RunningProcessActivity | 'thinking'
  readonly detail: string
  readonly preparing: boolean
  /** Thinking title composed from the counts when this title was desired; empty while a tool is live. */
  readonly thinking: string
}

const PROCESS_ICONS: Record<ProcessTitleActivity, ReactNode> = {
  thinking: <IconThinkOutlineRegular />,
  read: <IconBrowseOutlineRegular size={14} />,
  readImage: <IconBrowseOutlineRegular size={14} />,
  search: <IconSearchOutlineRegular size={14} />,
  edit: <IconEditOutlineRegular size={14} />,
  write: <IconEditOutlineRegular size={14} />,
  commands: <IconApiOutlineRegular />,
  code: <IconCodeOutlineRegular size={14} />,
  webSearch: <IconGlobeOutlineRegular />,
  webFetch: <IconBrowseOutlineRegular size={14} />,
  subagents: <IconAgentPresetOutlineRegular size={14} />,
  plan: <IconPlanOutlineRegular />,
  questions: <IconQuestionOutlineRegular />,
  tools: <IconSparkleRegular size={14} />,
  context: <IconContextInjectionOutlineRegular size={14} />,
}

function sameLiveProcessTitle(left: LiveProcessTitle, right: LiveProcessTitle): boolean {
  return left.activity === right.activity
    && left.detail === right.detail
    && left.preparing === right.preparing
    && left.thinking === right.thinking
}

function useStableLiveProcessTitle(desired: LiveProcessTitle, active: boolean): LiveProcessTitle {
  const [displayed, setDisplayed] = useState(desired)
  const displayedRef = useRef(displayed)
  const desiredRef = useRef(desired)
  const displayedAtRef = useRef(Date.now())
  useEffect(() => {
    desiredRef.current = desired
    if (!active || sameLiveProcessTitle(displayedRef.current, desired)) return
    const remaining = PROCESS_TITLE_MINIMUM_MS - (Date.now() - displayedAtRef.current)
    const commit = (): void => {
      const next = desiredRef.current
      displayedRef.current = next
      displayedAtRef.current = Date.now()
      setDisplayed(next)
    }
    if (remaining <= 0) {
      commit()
      return
    }
    const timer = setTimeout(commit, remaining)
    return () => { clearTimeout(timer) }
  }, [active, desired.activity, desired.detail, desired.preparing, desired.thinking])
  return active ? displayed : desired
}

interface ScrollEdges {
  readonly canScrollUp: boolean
  readonly canScrollDown: boolean
}

const AT_REST: ScrollEdges = { canScrollUp: false, canScrollDown: false }

export interface ChatGroupSeatProps {
  readonly groupKey: string
  readonly turn?: number
  readonly closed: boolean
  readonly summary: ProcessActivitySummary
  readonly liveProcessDetail?: boolean
  readonly open: boolean
  readonly onToggle: () => void
  readonly hidden?: boolean
  readonly t: Translate<ChatKey>
  readonly children: ReactNode
}

export const ChatGroupSeat = memo(function ChatGroupSeat({
  groupKey,
  turn = 1,
  closed,
  summary,
  liveProcessDetail = true,
  open,
  onToggle,
  hidden = false,
  t,
  children,
}: ChatGroupSeatProps) {
  const bodyId = useId()
  const bodyRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState<ScrollEdges>(AT_REST)

  const live = useStableLiveProcessTitle({
    activity: summary.running ?? 'thinking',
    detail: summary.runningDetail,
    preparing: summary.preparing === true,
    thinking: closed || summary.running !== undefined ? '' : thinkingTitle(summary, t),
  }, !closed)

  const label = closed
    ? processTitle(summary, t)
    : live.preparing
      ? t(`message.stepProcess.prepare.${live.activity === 'thinking' ? 'tools' : live.activity}`)
      : live.activity === 'thinking'
        ? live.thinking
        : t(`message.stepProcess.${live.activity}`)
  const detail = liveProcessDetail && !closed ? live.detail : ''
  const title = detail === '' ? label : `${label}${t('message.turnProcess.separator')}${detail}`
  const activity: ProcessTitleActivity = closed ? summary.counts[0]?.kind ?? 'thinking' : live.activity

  const syncEdges = useCallback(() => {
    const body = bodyRef.current
    if (body === null || !open || hidden) {
      setEdges(prev => (prev.canScrollUp || prev.canScrollDown ? AT_REST : prev))
      return
    }
    const maxScrollTop = Math.max(0, body.scrollHeight - body.clientHeight)
    const next: ScrollEdges = {
      canScrollUp: body.scrollTop > 1,
      canScrollDown: body.scrollTop < maxScrollTop - 1,
    }
    setEdges(prev => (prev.canScrollUp === next.canScrollUp && prev.canScrollDown === next.canScrollDown ? prev : next))
  }, [hidden, open])

  useLayoutEffect(() => {
    syncEdges()
    const body = bodyRef.current
    if (body === null || !open || hidden || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(syncEdges)
    observer.observe(body)
    if (contentRef.current !== null) observer.observe(contentRef.current)
    return () => { observer.disconnect() }
  }, [hidden, open, syncEdges])

  return (
    <div
      className={css.root}
      hidden={hidden || undefined}
      data-chat-group-key={groupKey}
      data-chat-flow-key={groupKey}
      data-chat-anchor-key={`group:${groupKey}`}
      data-chat-turn={turn}
      data-chat-paging-anchor={!open || undefined}
      data-step-process=""
    >
      <div>
        <button
          type="button"
          className={css.title}
          aria-expanded={open}
          aria-controls={bodyId}
          data-process-activity={activity}
          onClick={(event) => {
            event.currentTarget.focus()
            onToggle()
          }}
        >
          <span className={css.leading} aria-hidden="true">
            <span className={css.activityIcon} data-step-process-icon="">{PROCESS_ICONS[activity]}</span>
            <span className={css.chevron} data-step-process-chevron="">
              {open ? <IconChevronUpOutlineRegular /> : <IconChevronDownOutlineRegular />}
            </span>
          </span>
          <TextShimmer active={!closed}>
            <TextShimmer className={css.label}>{title}</TextShimmer>
          </TextShimmer>
        </button>
      </div>
      <div
        ref={bodyRef}
        id={bodyId}
        hidden={!open || undefined}
        className={clsx(css.body, edges.canScrollUp && css.fadeTop, edges.canScrollDown && css.fadeBottom)}
        data-step-process-body=""
        data-scroll-up={edges.canScrollUp || undefined}
        data-scroll-down={edges.canScrollDown || undefined}
        onScroll={syncEdges}
      >
        <div ref={contentRef} className={css.content} data-step-process-content="" data-chat-flow="">
          {children}
        </div>
      </div>
    </div>
  )
})
