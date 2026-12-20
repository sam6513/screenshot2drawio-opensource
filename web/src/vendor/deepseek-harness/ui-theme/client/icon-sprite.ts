/**
 * Adapted from `packages/client/ui-theme/src/client/icon-sprite.ts`
 * (DeepSeek Harness, MIT). Mounts the hidden `<svg data-dsh-icon-sprite>`
 * symbol table onto `document.body` so `<use href="#dsw-icon-...">` icons
 * inherit `currentColor` and CSS variables.
 */
import { ICON_SYMBOLS, type IconSymbolId } from '../../ui-primitives/client/index.ts'

const SVG_NS = 'http://www.w3.org/2000/svg'

export type IconReplacements = Readonly<Partial<Record<IconSymbolId, string>>>

const DROPPED_ATTRIBUTES = new Set(['width', 'height', 'xmlns', 'class', 'aria-hidden'])

function toSymbol(id: string, markup: string): SVGSymbolElement {
  const root = new DOMParser().parseFromString(markup, 'image/svg+xml').documentElement
  const symbol = document.createElementNS(SVG_NS, 'symbol')
  for (const { name, value } of root.attributes) {
    if (!DROPPED_ATTRIBUTES.has(name)) symbol.setAttribute(name, value)
  }
  symbol.id = id
  symbol.append(...[...root.childNodes].map(node => document.importNode(node, true)))
  return symbol
}

export function installIconSprite(
  target: HTMLElement = document.body,
  icons: IconReplacements = {},
): () => void {
  if (typeof document === 'undefined' || typeof DOMParser === 'undefined') return () => {}
  const sprite = document.createElementNS(SVG_NS, 'svg')
  sprite.setAttribute('aria-hidden', 'true')
  sprite.setAttribute('data-dsh-icon-sprite', '')
  sprite.style.cssText = 'position: absolute; width: 0; height: 0; overflow: hidden'
  for (const [id, fallback] of Object.entries(ICON_SYMBOLS) as [IconSymbolId, string][]) {
    const markup = icons[id] ?? fallback
    sprite.append(toSymbol(id, markup))
  }
  target.prepend(sprite)
  return () => { sprite.remove() }
}
