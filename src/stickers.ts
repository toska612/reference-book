import { findTerm } from './searchTerms'
import type { Item, Sticker } from './model'
import { current, db, items, save, transaction, valueOf, type Head } from './db'

// IDs identify saved favorites and names. Placed stickers keep their asset path.
function sticker(id: string, set: string, name: string, src: string, ratio: number): Item<Sticker> {
  return { kind: 'sticker', id, set, name, src, ratio, favorite: false }
}

// Keep search terms local. Only the short display name belongs in a saved sticker.
const seventeen = [
  ['scoups', 'S.Coups', 'scoups seungcheol kirschen'],
  ['jeonghan', 'Jeonghan', 'engel feder'],
  ['joshua', 'Joshua', 'jisoo gitarre'],
  ['jun', 'Jun', 'junhui katze'],
  ['hoshi', 'Hoshi', 'soonyoung tiger'],
  ['wonwoo', 'Wonwoo', 'brille buch'],
  ['woozi', 'Woozi', 'jihoon kopfhörer'],
  ['dk', 'DK', 'dokyeom seokmin mikrofon'],
  ['mingyu', 'Mingyu', 'hund welpe'],
  ['the8', 'The8', 'the 8 minghao tee'],
  ['seungkwan', 'Seungkwan', 'boo mandarine'],
  ['vernon', 'Vernon', 'hansol kamera'],
  ['dino', 'Dino', 'chan otter'],
  ['carat-bong', 'Carat Bong', 'caratbong lightstick'],
  ['diamond', 'Diamant', 'carat diamond'],
  ['mixtape', 'Mixtape 17', 'carat kassette'],
] as const

const keywords = new Map(
  seventeen.map(([id, , terms]) => ['seventeen-' + id, 'seventeen svt k-pop kpop ' + terms]),
)

export function matchesSticker(s: Item<Sticker>, filter: string, whole = false) {
  const text = [s.name, s.set, keywords.get(s.id)].join(' ').toLowerCase()
  return filter
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .every((word) => findTerm(text, word, whole) >= 0)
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
  sticker('birds-teacup', 'Vögel', 'Rosentasse', '/birds/teacup.webp', 490 / 438),
  sticker('birds-letter', 'Vögel', 'Briefpost', '/birds/letter.webp', 470 / 490),
  sticker('birds-swing', 'Vögel', 'Schaukel', '/birds/swing.webp', 492 / 512),
  sticker('birds-berry', 'Vögel', 'Erdbeerzeit', '/birds/berry.webp', 520 / 360),
  sticker('birds-moon', 'Vögel', 'Mondtraum', '/birds/moon.webp', 1),
  sticker('birds-bow', 'Vögel', 'Schleifenspiel', '/birds/bow.webp', 574 / 422),
  ...seventeen.map(([id, name]) =>
    sticker(
      'seventeen-' + id,
      'SEVENTEEN',
      name,
      '/seventeen/' + id + '.webp',
      id === 'mixtape' ? 627 / 550 : 1,
    ),
  ),
]

export function stickerLibrary(heads: Head[]) {
  // Deleted built-ins have a global deletion revision, just like removed imports.
  const overrides = new Set(heads.filter((h) => h.book === '*').map((h) => h.key))
  // Legacy imports have only a revision date. Retain that estimate on their next edit.
  const dates = new Map(
    heads.filter((h) => h.kind === 'sticker').map((h) => [h.key, h.versions[0].time]),
  )
  const saved = items<Sticker>(heads, 'sticker').map((s) =>
    s.addedAt != null || builtinIndex.has(s.id) ? s : { ...s, addedAt: dates.get(s.id) },
  )
  return [...builtinStickers.filter((s) => !overrides.has(s.id)), ...saved]
}

const builtinIndex = new Map(builtinStickers.map((s, i) => [s.id, i - builtinStickers.length]))
export const stickerOrders = {
  default: 'Standard',
  newest: 'Neueste zuerst',
  oldest: 'Älteste zuerst',
  name: 'Name (A–Z)',
}
export function sortStickers(list: Item<Sticker>[], order: string) {
  const name = (a: Item<Sticker>, b: Item<Sticker>) =>
    a.name.localeCompare(b.name, 'de', { numeric: true }) || a.id.localeCompare(b.id)
  if (order === 'name') return [...list].sort(name)
  if (order !== 'newest' && order !== 'oldest') return list
  const date = (s: Item<Sticker>) => builtinIndex.get(s.id) ?? s.addedAt ?? 0
  return [...list].sort(
    (a, b) => (order === 'newest' ? date(b) - date(a) : date(a) - date(b)) || a.id.localeCompare(b.id),
  )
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
      await save(
        '*',
        sticker.id,
        moveTo ? valueOf({ ...sticker, ...latest, id: sticker.id, set: moveTo }) : null,
      )
    }
  })
}
