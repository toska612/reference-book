// Run against npm run preview. Both local profiles use a simulated native token
// and Playwright handles all Drive requests before they leave the browser.
const { existsSync } = require('node:fs')
const { chromium, expect } = require('@playwright/test')
const entries = new Map(),
  sessions = new Map()
const root = 'https://www.googleapis.com'
const btn = (page, name) => page.getByRole('button', { name, exact: true })
async function profile(browser) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 840 } })
  page.setDefaultTimeout(18000)
  await page.addInitScript(() => {
    window.mac = { call: async (action) => (action === 'token' ? 'simuliert' : '') }
  })
  page.on('pageerror', (e) => console.error(e.message))
  await page.route(root + '/**', async (route) => {
    const request = route.request(),
      u = new URL(request.url()),
      method = request.method()
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-expose-headers': 'Location,Range',
      'access-control-allow-methods': 'GET,PUT,POST',
      'access-control-allow-headers':
        'Authorization,Content-Type,Content-Range,X-Upload-Content-Type,X-Upload-Content-Length',
    }
    const ok = (options) => route.fulfill({ status: 200, headers, ...options })
    if (method === 'OPTIONS') return ok()
    if (u.pathname.endsWith('/about'))
      return ok({
        json: {
          user: { permissionId: 'testprofil', emailAddress: 'test@example.invalid' },
          storageQuota: { usage: '1024', limit: '1073741824' },
        },
      })
    if (method === 'GET' && u.pathname.endsWith('/files'))
      return ok({
        json: {
          files: [...entries].map(([id, f]) => ({ id, name: f.name, size: String(f.body.length) })),
        },
      })
    if (method === 'POST') {
      const id = String(sessions.size + 1)
      sessions.set(id, request.postDataJSON().name)
      return ok({ headers: { ...headers, Location: root + '/test/' + id } })
    }
    const id = u.pathname.split('/').pop()
    if (method === 'PUT') {
      entries.set(id, { name: sessions.get(id), body: request.postDataBuffer() })
      return ok({ json: { id } })
    }
    if (method === 'GET' && entries.has(id)) return ok({ body: entries.get(id).body })
    return route.abort()
  })
  await page.goto('http://127.0.0.1:3000/')
  return page
}
async function sheet(p, text) {
  await btn(p, 'Notizblatt').click()
  const field = p.getByLabel('Notizblatt-Text')
  if (text !== 'Erste Fassung') await expect(field).toHaveValue('Erste Fassung')
  await field.fill(text)
  await btn(p, 'Blatt schließen').click()
}
async function sync(p, first = false) {
  if (await p.locator('.reader').count()) {
    await btn(p, 'Menü').click()
  }
  await btn(p, 'Google Drive').click()
  const dialog = p.getByRole('dialog', { name: 'Google Drive' })
  await btn(p, first ? 'Verbinden und abgleichen' : 'Jetzt synchronisieren').click()
  await expect(dialog).toContainText('Synchronisiert · 0 lokale Änderungen', { timeout: 14000 })
  await expect(dialog).toContainText('Letzter erfolgreicher Abgleich auf diesem Gerät')
  return dialog
}
;(async () => {
  const b = await chromium.launch({
    executablePath:
      process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
  })
  try {
    const a = await profile(b)
    await a.getByLabel('PDF-Datei', { exact: true }).setInputFiles('test-results/samples/Text.pdf')
    await sheet(a, 'Erste Fassung')
    await sync(a, true)
    await btn(a, 'Schließen').click()
    const c = await profile(b)
    await sync(c, true)
    await btn(c, 'Schließen').click()
    await btn(c, 'Weiterlesen').click()
    await btn(c, 'Notizblatt').waitFor()
    await c.locator('[data-page="1"] .words').first().waitFor()
    await Promise.all([a, c].map((p) => p.context().setOffline(true)))
    await sheet(a, 'Stand A')
    await sheet(c, 'Stand B')
    await a.context().setOffline(false)
    await expect(a.locator('footer')).toContainText('Synchronisiert', { timeout: 10000 })
    await c.context().setOffline(false)
    await expect(c.locator('footer')).toContainText('Konflikte', { timeout: 10000 })
    const d = await sync(c)
    await expect(d).toContainText('Stand A')
    await expect(d).toContainText('Stand B')
    c.once('dialog', (dialog) => dialog.accept())
    await d
      .locator('div')
      .filter({ hasText: 'Stand B' })
      .last()
      .getByRole('button', { name: 'Diese Fassung übernehmen' })
      .click()
    await expect(d).not.toContainText('Gleichzeitige Änderungen')
    await btn(c, 'Schließen').click()
    await sync(c)
    await sync(a)
    await btn(a, 'Schließen').click()
    await btn(a, 'Notizblatt').click()
    await expect(a.getByLabel('Notizblatt-Text')).toHaveValue('Stand B')
    const uploads = [...entries.values()].filter((f) => f.name.endsWith('.pdf')).length
    expect(uploads).toBe(1)
    console.log(
      '2 Browserprofile · unterbrochene Verbindung · 2 Fassungen · Konfliktwahl · nur 1 PDF-Upload',
    )
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err.message)
  process.exit(1)
})
