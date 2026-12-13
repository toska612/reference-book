const { app, safeStorage, shell } = require('electron')
const crypto = require('node:crypto')
const fs = require('node:fs/promises')
const http = require('node:http')
const path = require('node:path')
const file = () => path.join(app.getPath('userData'), 'drive-session.bin')
const scope = 'https://www.googleapis.com/auth/drive.appdata'
const random = () => crypto.randomBytes(40).toString('base64url')
async function load() {
  try {
    return JSON.parse(safeStorage.decryptString(await fs.readFile(file())))
  } catch (e) {
    if (e.code === 'ENOENT') return {}
    throw Error('Schlüsselbund gesperrt oder Google-Konfiguration nicht lesbar.')
  }
}
async function store(config) {
  if (!safeStorage.isEncryptionAvailable()) throw Error('macOS-Schlüsselbund nicht verfügbar.')
  await fs.writeFile(file() + '.tmp', safeStorage.encryptString(JSON.stringify(config)), { mode: 0o600 })
  await fs.rename(file() + '.tmp', file())
}
async function authorize(client_id) {
  const state = random(),
    code_verifier = random()
  const code_challenge = crypto.createHash('sha256').update(code_verifier).digest('base64url')
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1')
      if (url.pathname !== '/callback' || url.searchParams.get('state') !== state) {
        res.writeHead(400)
        res.end()
        return
      }
      const code = url.searchParams.get('code')
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(
        code
          ? 'Die Anmeldung ist abgeschlossen. Dieses Fenster kann geschlossen werden.'
          : 'Anmeldung abgebrochen.',
      )
      finish()
      if (code) resolve({ code, code_verifier, redirect_uri, grant_type: 'authorization_code' })
      else reject(Error('Google-Anmeldung abgebrochen.'))
    })
    let redirect_uri
    const timer = setTimeout(() => {
      finish()
      reject(Error('Zeit für die Anmeldung abgelaufen.'))
    }, 180000)
    function finish() {
      clearTimeout(timer)
      server.close()
    }
    server.on('error', () => {
      finish()
      reject(Error('Lokale Rückleitung konnte nicht geöffnet werden.'))
    })
    server.listen(0, '127.0.0.1', () => {
      redirect_uri = 'http://127.0.0.1:' + server.address().port + '/callback'
      const params = new URLSearchParams({
        client_id,
        redirect_uri,
        scope,
        state,
        code_challenge,
        code_challenge_method: 'S256',
        response_type: 'code',
        access_type: 'offline',
        prompt: 'consent select_account',
      })
      shell.openExternal('https://accounts.google.com/o/oauth2/v2/auth?' + params).catch(() => {
        finish()
        reject(Error('Browser nicht verfügbar.'))
      })
    })
  })
}
exports.token = async ({ interactive, client, secret }) => {
  let cfg = await load()
  if (client) cfg = { client_id: client.trim(), client_secret: secret?.trim() }
  const { client_id, client_secret, refresh_token } = cfg
  if (!client_id?.endsWith('.apps.googleusercontent.com'))
    throw Error('Bitte die Desktop-Client-ID aus Google Cloud eintragen.')
  if (!refresh_token && interactive !== 'true') throw Error('Google Drive erneut verbinden.')
  const args = refresh_token
    ? { refresh_token, grant_type: 'refresh_token' }
    : await authorize(client_id)
  const result = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ client_id, ...(client_secret ? { client_secret } : {}), ...args }),
  })
  const data = await result.json()
  if (!result.ok || !data.access_token)
    throw Error('Google-Anmeldung fehlgeschlagen. Desktop-Client prüfen oder erneut verbinden.')
  if (data.refresh_token) await store({ client_id, client_secret, refresh_token: data.refresh_token })
  return data.access_token
}
exports.disconnect = async () => {
  await fs.rm(file(), { force: true })
  return ''
}
