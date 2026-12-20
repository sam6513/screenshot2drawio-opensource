/**
 * Minimal typed slot & translator shim for standalone mounting of upstream
 * DeepSeek Harness Web UI components without the Cordis plugin runtime.
 */
import type { ReactNode } from 'react'

// Augmented by upstream `locales.ts` modules via `declare module`
export interface LocaleNamespaceMap {}

export type TranslateParams = Readonly<Record<string, string | number>>

export type Translate<K extends string = string> = (
  key: K,
  params?: TranslateParams,
) => string

export type TranslateNS<NS extends keyof LocaleNamespaceMap> =
  Translate<Extract<LocaleNamespaceMap[NS], string>>

/**
 * Create a dictionary-backed translator supporting `{param}` interpolation.
 */
export function createTranslator<const Dict extends Readonly<Record<string, string>>>(
  dictionary: Dict,
): Translate<Extract<keyof Dict, string>> {
  return (key, params) => {
    const template = dictionary[key] ?? key
    if (params === undefined) return template
    return template.replace(/\{(\w+)\}/g, (_, token: string) => {
      const value = params[token]
      return value === undefined ? `{${token}}` : String(value)
    })
  }
}

export type UseSelector<T> = <R>(
  selector: (snapshot: T) => R,
  isEqual?: (left: R, right: R) => boolean,
) => R

export interface RenderSlotOptions<H = unknown> {
  readonly entryKey?: string
  readonly only?: string
  readonly fallback?: ReactNode
  readonly children?: ReactNode
  readonly hookContext?: H
}

export type SlotRenderer = (
  slot: string,
  props: Record<string, unknown>,
  options?: RenderSlotOptions,
) => ReactNode

export type FactorySlotRenderer = (
  slot: string,
  props: Record<string, unknown>,
  options?: { readonly slots?: Readonly<Record<string, unknown>> },
) => ReactNode
