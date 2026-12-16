// Serve only the built app and an explicitly requested local test build.
import { createServer } from 'node:http'
import { createReadStream, readFileSync, statSync, existsSync } from 'node:fs'
import { extname, resolve, sep } from 'node:path'
const root = resolve('dist')
const apk = resolve('android/app/build/outputs/apk/debug/app-debug.apk')
const expose = process.argv.includes('--apk')
if (expose && !existsSync(apk)) throw Error('Zuerst npm run android ausführen.')
const html = () =>
  readFileSync(resolve(root, 'index.html'), 'utf8').replace(
    '</head>',
    (expose ? '<meta name="android-test-build" content="/Buch-App.apk">' : '') + '</head>',
  )
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.apk': 'application/vnd.android.package-archive',
}
createServer((req, res) => {
  let path
  try {
    path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
  } catch {
    res.writeHead(400)
    res.end()
    return
  }
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(405)
    res.end()
    return
  }
  const install = expose && path === '/Buch-App.apk'
  const file = install ? apk : resolve(root, '.' + path)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cache-Control', 'private, no-store')
  if (path === '/' || path === '/index.html') {
    res.setHeader('Content-Type', mime['.html'])
    res.end(html())
    return
  }
  const info = (install || file.startsWith(root + sep)) && statSync(file, { throwIfNoEntry: false })
  if (!info || !info.isFile()) {
    res.writeHead(404)
    res.end()
    return
  }
  if (install) res.setHeader('Content-Disposition', 'attachment; filename="Buch-App.apk"')
  res.setHeader('Content-Length', info.size)
  res.setHeader('Content-Type', mime[extname(file)] || 'application/octet-stream')
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  createReadStream(file)
    .on('error', () => res.destroy())
    .pipe(res)
}).listen(Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1')
