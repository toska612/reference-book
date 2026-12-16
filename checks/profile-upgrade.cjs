// Run from the project root after building both versions. All data is synthetic.
// node checks/profile-upgrade.cjs ../reference-book-0.1/dist
const { existsSync, mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve, sep } = require('node:path')
const { chromium, expect } = require('@playwright/test')
const oldPath = process.argv[2]
if (!oldPath || !existsSync(join(oldPath, 'index.html')) || !existsSync('dist/index.html'))
  throw Error(
    'Bitte die bisherige und die aktuelle App bauen und den Pfad zum bisherigen dist-Ordner angeben.',
  )
const profile = mkdtempSync(join(tmpdir(), 'reader-upgrade-'))

async function snapshot(page) {
  return page.evaluate(async () => {
    function request(op) {
      return new Promise((resolve, reject) => {
        op.onsuccess = () => resolve(op.result)
        op.onerror = () => reject(op.error)
      })
    }
    const db = await request(indexedDB.open('BuchApp'))
    const read = (store) => request(db.transaction(store).objectStore(store).getAll())
    const [heads, queue, files] = await Promise.all(['heads', 'pending', 'files'].map(read))
    db.close()
    // The local reading position can advance on opening a book.
    const data = heads.filter((h) => h.kind !== 'position')
    const pending = queue.filter((r) => r.value?.kind !== 'position')
    const hash = await crypto.subtle.digest('SHA-256', await files[0].blob.arrayBuffer())
    return {
      data,
      pending,
      hash: Array.from(new Uint8Array(hash)),
      device: localStorage.getItem('device'),
    }
  })
}
async function run(previous) {
  const root = resolve(previous ? oldPath : 'dist')
  const context = await chromium.launchPersistentContext(profile, {
    executablePath:
      process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    viewport: { width: 1366, height: 840 },
  })
  try {
    const p = context.pages()[0],
      btn = (name) => p.getByRole('button', { name, exact: true }),
      field = (name) => p.getByLabel(name, { exact: true })
    // Use one origin for both real builds without exposing a server or accessing a real profile.
    const origin = 'http://127.0.0.1:4123'
    await p.route('**/*', (route) => {
      const url = new URL(route.request().url())
      const path = resolve(
        root,
        '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)),
      )
      if (url.origin !== origin || !path.startsWith(root + sep) || !existsSync(path))
        return route.abort()
      return route.fulfill({ path, headers: { 'cache-control': 'no-store' } })
    })
    await p.goto(origin)
    if (previous) {
      await expect(p).toHaveTitle('Buch-App')
      await field('PDF-Datei').setInputFiles('test-results/samples/Text.pdf')
      const surface = p.locator('.surface[data-page="1"]')
      await surface.locator('.words span').filter({ hasText: 'Blumenwiese' }).first().dblclick()
      await btn('Markieren').click()
      await btn('Lesezeichen hinzufügen').click()
      await btn('Zeichenwerkzeuge').click()
      await btn('Kommentar').click()
      await surface.click({ position: { x: 170, y: 175 } })
      await field('Notiztext').fill('Meine bisherige Notiz')
      await btn('Kommentar schließen').click()
      await btn('Sticker').click()
      await p.locator('input[accept="image/*"]').setInputFiles('test-results/samples/Siegel.png')
      await btn('Siegel').click()
      await surface.click({ position: { x: 270, y: 345 } })
      await btn('Schreiben').click()
      await field('Notizblatt-Text').fill('Altes Blatt')
      await btn('Blatt schließen').click()
      await btn('Sammlungen').click()
      await btn('Neue Sammlung').click()
      await p.getByPlaceholder('Name der Sammlung').fill('Lernstoff')
      await field('PDF-Seiten').fill('1, 4')
      await btn('Sammlung öffnen').click()
      await expect(btn('Lernstoff · Zum Original')).toBeVisible()
      await btn('Menü').click()
      await btn('Lokal speichern').click()
    } else {
      await expect(p).toHaveTitle('+°ღ wiktoria¹⁷★')
      await btn('Weiterlesen').click()
      await expect(btn('Lernstoff · Zum Original')).toBeVisible()
      await expect(btn('Lesezeichen entfernen')).toHaveAttribute('aria-pressed', 'true')
      await p.locator('.marginComment').click()
      await expect(field('Notiztext')).toHaveValue('Meine bisherige Notiz')
      await btn('Kommentar schließen').click()
      await btn('Notizblatt').click()
      await expect(field('Notizblatt-Text')).toHaveValue('Altes Blatt')
    }
    const state = await snapshot(p)
    expect(state.data.map((h) => h.kind).sort()).toEqual([
      'book',
      'bookmark',
      'collection',
      'mark',
      'mark',
      'mark',
      'sheet',
      'sticker',
    ])
    expect(state.pending).toHaveLength(8)
    return state
  } finally {
    await context.close()
  }
}

;(async () => {
  try {
    const before = await run(true),
      after = await run(false)
    expect(after).toEqual(before)
    console.log(
      '0.1 → 0.2 · Original-PDF, Gerätekennung, 8 Datensätze mit Versionen und 8 ausstehende Änderungen identisch.',
    )
  } finally {
    rmSync(profile, { recursive: true, force: true })
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
