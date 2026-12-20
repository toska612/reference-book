import type { Item, Sticker } from './model'
import { current, db, items, save, transaction, valueOf, type Head } from './db'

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

export function stickerLibrary(heads: Head[]) {
  // Deleted built-ins have a global deletion revision, just like removed imports.
  const overrides = new Set(heads.filter((h) => h.book === '*').map((h) => h.key))
  return [...builtinStickers.filter((s) => !overrides.has(s.id)), ...items<Sticker>(heads, 'sticker')]
}

// A set consists of its members. Only change the confirmed library items, never placed images.
export function removeStickers(list: Item<Sticker>[], moveTo?: string) {
  return transaction(async () => {
    const records = await db.heads.bulkGet(list.map((s) => s.id))
    for (const [i, sticker] of list.entries()) {
      const head = records[i]
      const latest = head ? current(head) : builtinStickers.find((s) => s.id === sticker.id)
      if (
        (head && head.book !== '*') ||
        latest?.kind !== 'sticker' ||
        latest.set !== sticker.set ||
        latest.name !== sticker.name ||
        latest.src !== sticker.src
      )
        throw Error('Die Sticker wurden inzwischen geändert. Bitte wähle sie erneut aus.')
      await save('*', sticker.id, moveTo ? valueOf({ ...latest, id: sticker.id, set: moveTo }) : null)
    }
  })
}
