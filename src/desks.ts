import { scanDefaults, type View } from './model'

const classic = {
  plain: 'Schlicht',
  bows: 'Schleifen',
  roses: 'Rosen',
  meadow: 'Blumenwiese',
  gingham: 'Vichy-Karo',
  moon: 'Mondlicht',
}
const birds = {
  reading: 'Lesepause',
  tea: 'Rosentee',
  dreams: 'Mondtraum',
}
const seventeen = {
  carat: 'CARAT',
  mixtape: 'Mixtape',
  members: 'Alle 13',
}
export const deskGroups = { Klassisch: classic, 'Unsere Vögel': birds, SEVENTEEN: seventeen }
export const deskNames = { ...classic, ...birds, ...seventeen }
export type Pattern = keyof typeof deskNames
export type DeskMode = 'light' | 'dark'
export type Desk = { mode: DeskMode; color: string; pattern: Pattern }
type Patterns = Record<DeskMode, Pattern> & { version: number }
export const defaultPatterns: Patterns = { light: 'plain', dark: 'plain', version: 2 }

export function isPattern(value: unknown): value is Pattern {
  return typeof value === 'string' && Object.hasOwn(deskNames, value)
}

export function readPatterns(saved: Partial<Patterns>): Patterns {
  // The unversioned preference stored 'bows' even when the picker was never opened.
  const patterns = { ...defaultPatterns }
  for (const mode of ['light', 'dark'] as const) {
    const choice = saved[mode]
    if (isPattern(choice) && (saved.version || choice !== 'bows')) patterns[mode] = choice
  }
  return patterns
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
