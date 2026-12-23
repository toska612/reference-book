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

const coquette = [
  ['ballet', 'Ballettschuhe', 343 / 434, 'ballett spitzenschuhe satin'],
  ['letter', 'Rosenbrief', 420 / 394, 'brief post umschlag rosen siegel'],
  ['cherries', 'Kirschen mit Schleife', 398 / 410, 'kirsche karo'],
  ['perfume', 'Parfümflakon', 330 / 422, 'parfum parfüm duft'],
  ['swan', 'Schwan mit Krone', 444 / 420, 'schleife'],
  ['cake', 'Erdbeertorte', 441 / 422, 'erdbeere torte kuchen'],
  ['mirror', 'Rosenspiegel', 321 / 447, 'spiegel handspiegel rosen'],
  ['tulips', 'Tulpenstrauß', 431 / 457, 'blumen blumenstrauß tulpen'],
] as const

const keywords = new Map([
  ...seventeen.map(([id, , terms]) => ['seventeen-' + id, 'seventeen svt k-pop kpop ' + terms] as const),
  ...coquette.map(([id, , , terms]) => ['coquette-' + id, terms] as const),
])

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
  ...coquette.map(([id, name, ratio]) =>
    sticker('coquette-' + id, 'Coquette', name, '/coquette/' + id + '.webp', ratio),
  ),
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
  sticker('birds-picnic', 'Vögel', 'Blütenpicknick', '/birds/picnic.webp', 1),
  sticker('birds-parasol', 'Vögel', 'Spitzenschirm', '/birds/parasol.webp', 1),
  sticker('birds-palette', 'Vögel', 'Farbenzauber', '/birds/palette.webp', 1),
  sticker('birds-music', 'Vögel', 'Lieblingslied', '/birds/music.webp', 1),
  sticker('birds-violin', 'Vögel', 'Geigenstunde', '/birds/violin.webp', 1),
  sticker('birds-macarons', 'Vögel', 'Macarons', '/birds/macarons.webp', 1),
  sticker('birds-notes', 'Vögel', 'Notizen mit Schleife', '/birds/notes.webp', 1160 / 602),
  sticker('birds-binder', 'Vögel', 'Neue Seiten', '/birds/binder.webp', 1130 / 631),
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
  // Replacing a built-in in place keeps its position when its set is renamed.
  const library = new Map(builtinStickers.map((s) => [s.id, s]))
  for (const h of heads) if (h.book === '*' && h.kind === 'deleted') library.delete(h.key)
  // Legacy imports have only a revision date. Retain that estimate on their next edit.
  const dates = new Map(
    heads.filter((h) => h.kind === 'sticker').map((h) => [h.key, h.versions[0].time]),
  )
  for (const s of items<Sticker>(heads, 'sticker')) {
    if (s.addedAt == null && !builtinIndex.has(s.id)) s.addedAt = dates.get(s.id)
    library.set(s.id, s)
  }
  return [...library.values()]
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

// Sets are stored on their members. Read the full library in the same transaction so
// a search filter, a recent favorite or a concurrent deletion can't split the set.
export function renameStickerSet(from: string, input: string) {
  const name = input.trim()
  return transaction(async () => {
    const sameName = (s: string) => s.localeCompare(name, 'de', { sensitivity: 'accent' }) === 0
    if (!name || ['Alle', 'Favoriten'].some(sameName))
      throw Error('Bitte wähle einen Namen außerhalb der Filter „Alle“ und „Favoriten“.')
    const library = stickerLibrary(await db.heads.where('book').equals('*').toArray())
    const members = library.filter((s) => s.set === from)
    if (!members.length) throw Error('Dieses Set gibt es nicht mehr.')
    if (library.some((s) => s.set !== from && sameName(s.set)))
      throw Error('Es gibt bereits ein Set mit diesem Namen.')
    if (from !== name)
      for (const sticker of members) await save('*', sticker.id, valueOf({ ...sticker, set: name }))
    return name
  })
}

// Only change the confirmed library items, never placed images.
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
