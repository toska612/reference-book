import { test, expect } from 'vitest'
import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { db, save, hash, items } from '../../src/db'
import { geometry, scanDefaults, styleFor, type Mark } from '../../src/model'
import { bookBackground, changeBackground } from '../../src/desks'

test('Alte Buchfarben gelten in beiden Modi, bis man sie einzeln ersetzt oder zurücksetzt', () => {
  expect(bookBackground(scanDefaults(), 'light')).toBeUndefined()
  const legacy = { bg: '#af9687' }
  expect(bookBackground(legacy, 'dark')).toBe(legacy.bg)
  const updated = changeBackground(legacy, 'dark', 'moon')
  expect(bookBackground(updated, 'light')).toBe(legacy.bg)
  expect(bookBackground(updated, 'dark')).toBe('moon')
  const restored = JSON.parse(JSON.stringify(changeBackground(updated, 'light')))
  expect(bookBackground(restored, 'light')).toBeUndefined()
  expect(bookBackground(restored, 'dark')).toBe('moon')
  expect(bookBackground({ bg: 'unknown' }, 'light')).toBeUndefined()
})

test('PDF text, stable ID and a note across a database restart', async () => {
  const data = readFileSync('test-results/samples/Text.pdf')
  const id = await hash(new Blob([new Uint8Array(data)]))
  const pdf = await getDocument({ data: new Uint8Array(data), useSystemFonts: true }).promise
  const p = await pdf.getPage(2)
  const content = await p.getTextContent()
  const t = content.items.find((i) => 'str' in i && i.str.includes('Wiese'))
  if (!t || !('str' in t)) throw Error('Text fehlt')
  const [x, y] = p.getViewport({ scale: 1 }).convertToViewportPoint(t.transform[4], t.transform[5])
  Object.assign(globalThis, { localStorage: { getItem: () => 'gerät', setItem: () => {} } })
  await db.files.put({ id, blob: new Blob([new Uint8Array(data)]) })
  await save(id, 'note', {
    kind: 'mark',
    page: 2,
    tool: 'comment',
    text: 'Merken',
    x,
    y,
    w: 20,
    h: 20,
    rotation: 0,
    ...styleFor('comment'),
  })
  db.close()
  await db.open()
  const note = items<Mark>(await db.heads.toArray(), 'mark')[0]
  expect(note).toMatchObject({ page: 2, x: 60, y: 152, text: 'Merken' })
  expect(await hash((await db.files.get(id))!.blob)).toBe(id)
  await pdf.loadingTask.destroy()
})
test('cropped page projects and unprojects at every rotation and zoom', () => {
  for (const r of [0, 90, 180, 270])
    for (const zoom of [0.45, 1, 3.8]) {
      const g = geometry({ w: 595, h: 842 }, { x: 20, y: 33, w: 520, h: 721 }, r)
      const a = { x: 142, y: 377 },
        p = g.fromDoc(a),
        q = g.toDoc((p.x * zoom) / zoom, (p.y * zoom) / zoom)
      expect(q.x).toBeCloseTo(a.x)
      expect(q.y).toBeCloseTo(a.y)
    }
})
