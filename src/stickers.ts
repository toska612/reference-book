import type { Item, Sticker } from './model'

// IDs identify saved favorites and names. Placed stickers keep their asset path.
function sticker(id: string, set: string, name: string, src: string, ratio: number): Item<Sticker> {
  return { kind: 'sticker', id, set, name, src, ratio, favorite: false }
}

export const builtinStickers = [
  sticker('builtin0', 'Coquette', 'Schleife', '/bow.png', 120 / 92),
  sticker('builtin1', 'Coquette', 'Herzsiegel', '/heart.svg', 1),
  sticker('builtin2', 'Coquette', 'Lesezeichen', '/ribbon.svg', 0.6),
  sticker('builtin3', 'Coquette', 'Blüte', '/flower.svg', 1),
  sticker('birds-pair', 'Vögel', 'Kuschelzeit', '/parrotlets.webp', 1610 / 977),
  sticker('birds-read', 'Vögel', 'Lesestunde', '/birds/read.webp', 1536 / 1024),
  sticker('birds-fly', 'Vögel', 'Rundflug', '/birds/fly.webp', 1536 / 1024),
  sticker('birds-sleep', 'Vögel', 'Mittagsschlaf', '/birds/sleep.webp', 1609 / 977),
  sticker('birds-blue', 'Vögel', 'Bleistift', '/birds/blue.webp', 1),
  sticker('birds-mint', 'Vögel', 'Blumengruß', '/birds/mint.webp', 1),
]
