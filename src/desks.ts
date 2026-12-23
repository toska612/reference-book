import { scanDefaults, type View } from './model'

export const deskNames = {
  plain: 'Schlicht',
  bows: 'Schleifen',
  roses: 'Rosen',
  meadow: 'Blumenwiese',
  gingham: 'Vichy-Karo',
  moon: 'Mondlicht',
} as const
export type Pattern = keyof typeof deskNames
export type DeskMode = 'light' | 'dark'
export type Desk = { mode: DeskMode; color: string; pattern: Pattern }
export const defaultPatterns: Record<DeskMode, Pattern> = { light: 'bows', dark: 'bows' }

export function isPattern(value: unknown): value is Pattern {
  return typeof value === 'string' && Object.hasOwn(deskNames, value)
}

// Older views saved a single custom colour. Keep it for both themes until each
// has been changed explicitly. A missing choice inherits the device preference.
type Backgrounds = Pick<View, 'bg' | 'backgrounds'>
export function bookBackground(view: Backgrounds, mode: DeskMode) {
  const legacy = view.bg === scanDefaults().bg ? undefined : view.bg
  const value = view.backgrounds ? view.backgrounds[mode] : legacy
  if (isPattern(value) || (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value))) return value
}

export function changeBackground(view: Backgrounds, mode: DeskMode, value?: string): Backgrounds {
  const backgrounds = view.backgrounds ?? {
    light: bookBackground(view, 'light'),
    dark: bookBackground(view, 'dark'),
  }
  return { bg: scanDefaults().bg, backgrounds: { ...backgrounds, [mode]: value } }
}
