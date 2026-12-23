import 'fake-indexeddb/auto'
import { beforeEach, expect, test, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { db, hash, addBook, save, current, integrate, transaction } from '../../src/db'
import { saveCopies, history, type Target } from '../../src/backups'
import { inspectArchive, restoreChecked } from '../../src/archive'
import { type Book, type Sheet } from '../../src/model'

const pdf = new Blob([new Uint8Array(readFileSync('test-results/samples/Text.pdf'))])
const id = await hash(pdf)
const info: Book = {
  kind: 'book',
  title: 'Blüten / Wiese',
  author: '',
  size: pdf.size,
  cover: 'data:image/png;base64,QQ==',
  count: 8,
  first: { w: 595, h: 842 },
  scan: false,
  outline: [],
  labels: [],
}
const note: Sheet = { kind: 'sheet', name: 'Wiese', text: 'Gelb', paper: 'Punktiert', size: 16, page: 3 }
const files = new Map<string, Blob>()
const disk: Target = {
  async write(blob, entry) {
    expect(await hash(blob)).toBe(entry.digest)
    files.set(entry.name, blob)
  },
  async retire(entry) {
    files.delete(entry.name)
  },
}
const backup = (day: number, target = disk) =>
  saveCopies('test', target, 'daily', () => {}, undefined, new Date(2026, 3, day, 14))
beforeEach(async () => {
  vi.stubGlobal('localStorage', { getItem: () => 'mac', setItem: () => {} })
  files.clear()
  await Promise.all(db.tables.map((t) => t.clear()))
  await addBook(id, info, pdf)
  await save(id, 'note', note)
})

test('Sichert bei Änderungen einmal pro Tag. Änderungen während des Kopierens und vom anderen Gerät bleiben fällig', async () => {
  expect(
    await backup(1, {
      ...disk,
      async write(blob, entry) {
        await disk.write(blob, entry)
        await save(id, 'note', { ...note, text: 'Während des Kopierens' })
      },
    }),
  ).toBe(1)
  expect(await backup(1)).toBe(0)
  expect(await backup(2)).toBe(1)
  await save(id, id + ':pos', { kind: 'position', page: 4, y: 2 })
  expect(await backup(3)).toBe(0)
  await transaction(() =>
    integrate({
      key: 'tablet',
      book: id,
      time: Date.now(),
      rev: 'tablet-1',
      clock: { tablet: 1 },
      value: note,
    }),
  )
  expect(await backup(3)).toBe(1)
  expect(await backup(4)).toBe(0)
  expect(await saveCopies('test', disk, 'change', () => {}, id)).toBe(1)
  expect((await history('test'))[0].reason).toBe('change')
})

test('Nur verifizierte ZIPs verdrängen alte Stände. Bei Schreibfehlern bleiben alle sieben lesbar', async () => {
  for (let day = 1; day <= 7; day++) {
    await save(id, 'note', { ...note, text: String(day) })
    await backup(day)
  }
  const before = [...files.keys()]
  await save(id, 'note', { ...note, text: 'Acht' })
  await expect(
    backup(8, {
      ...disk,
      write: async () => {
        throw Error('Datenträger ist voll')
      },
    }),
  ).rejects.toThrow('voll')
  expect([...files.keys()]).toEqual(before)
  expect(await backup(8)).toBe(1)
  expect(files.size).toBe(7)
  expect(files.has(before[0])).toBe(false)
  for (const entry of await history('test')) {
    const checked = await inspectArchive(files.get(entry.name)!)
    expect(checked.book).toBe(id)
  }
  await db.files.put({ id, blob: new Blob(['defekt']) })
  await expect(saveCopies('test', disk, 'change', () => {}, id)).rejects.toThrow('beschädigt')
  expect(files.size).toBe(7)
})

test('Prüfen schreibt nichts. Nur bei bewusster Auswahl kommen gelöschte Einträge zurück, neuer Text bleibt erhalten', async () => {
  await save(id, 'keep', note)
  await save(id, 'bookmark', { kind: 'bookmark', name: 'Kapitel 3', color: '#f00', page: 3, y: 0 })
  await backup(1)
  await save(id, 'keep', { ...note, text: 'Neue Fassung' })
  await save(id, 'note', null)
  await save(id, 'bookmark', null)
  const file = [...files.values()][0]
  const before = await db.heads.toArray()
  const checked = await inspectArchive(file)
  expect(await db.heads.toArray()).toEqual(before)
  await expect(inspectArchive(file.slice(0, -100))).rejects.toThrow()
  await restoreChecked(checked)
  expect(current(await db.heads.get('note'))).toBeNull()
  await restoreChecked(checked, true)
  expect(current(await db.heads.get('keep'))).toMatchObject({ text: 'Neue Fassung' })
  expect(current(await db.heads.get('note'))).toMatchObject({ text: 'Gelb' })
  expect(current(await db.heads.get('bookmark'))).toMatchObject({ name: 'Kapitel 3' })
  expect(await db.pending.where('key').equals('note').count()).toBe(1)
})

test('Eine ZIP mit einem Eintrag eines anderen Buchs wird vollständig zurückgerollt', async () => {
  await backup(1)
  const checked = await inspectArchive([...files.values()][0])
  await Promise.all(db.tables.map((t) => t.clear()))
  await save('a'.repeat(64), 'note', { ...note, text: 'Anderes Buch' })
  await expect(restoreChecked(checked)).rejects.toThrow('anderen Buch')
  expect(current(await db.heads.get('note'))).toMatchObject({ text: 'Anderes Buch' })
  expect(await db.heads.get(id)).toBeUndefined()
  expect(await db.files.get(id)).toBeUndefined()
})
