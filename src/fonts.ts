export const fonts = [
  'Inter',
  'Lora',
  'Playfair Display',
  'Cormorant Garamond',
  'Dancing Script',
  'Caveat',
  'serif',
  'monospace',
]
export function family(font?: string) {
  return font && fonts.includes(font) ? font : 'Inter'
}

export function loadFont(font?: string) {
  const descriptor = '16px ' + family(font)
  if (typeof document !== 'undefined' && document.fonts && !document.fonts.check(descriptor))
    return document.fonts.load(descriptor).catch(() => [])
}
