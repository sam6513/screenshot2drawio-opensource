/**
 * Adapted from `packages/client/ui-tool/src/client/tool/components/ToolRow.tsx`
 * (DeepSeek Harness, MIT, commit 841f76d3c51966375ebed9b25512ebce4ac02079).
 * Renders public tool summary rows using upstream DisclosureRow, TextShimmer,
 * and ToolRow.module.css without private inputs/CoT.
 */
import { memo, useMemo, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { DisclosureRow, IconInspectOutlineRegular, TextShimmer } from '../../../../ui-primitives/client/index.ts'
import type { Translate } from '../../../../ui-slots/client.ts'
import css from './ToolRow.module.css'

export type ToolRowVariant = 'search' | 'read' | 'bash' | 'write' | 'edit' | 'code' | 'others'
export type PublicToolState = 'preparing' | 'running' | 'ok' | 'error' | 'stopped'

export interface PublicToolRowProps {
  readonly variant?: ToolRowVariant
  readonly toolName?: string
  readonly icon: ReactNode
  readonly title: string
  readonly summary: string
  readonly errorSummary?: string | null
  readonly detailText?: string
  readonly state: PublicToolState
  readonly onInspect?: () => void
  readonly t: Translate<'row.preparing' | 'row.running' | 'row.failed' | 'row.stopped' | 'row.output' | 'row.inspect'>
}

function stateStatus(
  state: PublicToolState,
  t: PublicToolRowProps['t'],
): string | null {
  switch (state) {
    case 'preparing': return t('row.preparing')
    case 'running': return t('row.running')
    case 'error': return t('row.failed')
    case 'stopped': return t('row.stopped')
    default: return null
  }
}

export const ToolRow = memo(function ToolRow({
  variant = 'others',
  toolName,
  icon,
  title,
  summary,
  errorSummary,
  detailText,
  state,
  onInspect,
  t,
}: PublicToolRowProps) {
  const [expanded, setExpanded] = useState(false)
  const running = state === 'running' || state === 'preparing'
  const expandable = state !== 'preparing' && detailText !== undefined && detailText !== ''
  const open = expanded && expandable
  const status = stateStatus(state, t)
  const failureLine = state === 'error'
    ? errorSummary ?? (summary !== '' ? summary : t('row.failed'))
    : null
  const summaryText = failureLine ?? summary

  const collapsedContent = useMemo(() => summaryText !== '' && (
    <>
      <span className={css.sep} data-shimmer-decoration aria-hidden />
      <span
        className={clsx(
          css.summary,
          state === 'error' && css.errorSummary,
          state === 'stopped' && css.stoppedSummary,
        )}
      >
        <TextShimmer>{summaryText}</TextShimmer>
      </span>
    </>
  ), [state, summaryText])

  const expandedContent = useMemo(() => open && detailText !== undefined ? (
    <div className={css.bodyWrap}>
      <div className={css.ioCard}>
        <div className={css.ioSection}>
          <span className={css.ioLabel}>{t('row.output')}</span>
          <span className={css.ioText} data-error={state === 'error' || undefined}>{detailText}</span>
        </div>
      </div>
      {onInspect !== undefined && (
        <button type="button" className={css.fileLink} onClick={onInspect}>
          <IconInspectOutlineRegular size={12} /> {t('row.inspect')}
        </button>
      )}
    </div>
  ) : undefined, [detailText, onInspect, open, state, t])

  return (
    <div className={css.root} data-inspect-scope data-variant={variant} data-tool={toolName} data-state={state}>
      {status !== null && <span className={css.visuallyHidden}>{status}</span>}
      <DisclosureRow
        rowClassName={css.row}
        leadingClassName={css.leading}
        titleClassName={css.title}
        icon={icon}
        title={title}
        running={running}
        open={open}
        expandable={expandable}
        expandOnRowClick={expandable}
        keepContentWhenOpen
        onToggle={() => { setExpanded(prev => !prev) }}
        collapsedContent={collapsedContent}
      >
        {expandedContent}
      </DisclosureRow>
    </div>
  )
})
