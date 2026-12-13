// Cross-package the Electron files. Only macOS can compile the PDFKit helper and sign the bundle.
import { packager } from '@electron/packager'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  cpSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  mkdtempSync,
  chmodSync,
} from 'node:fs'
import { join, resolve } from 'node:path'

const arch = process.argv[2]
if (!['arm64', 'x64'].includes(arch) || process.platform !== 'linux') {
  throw Error('Bitte unter Linux arm64 oder x64 angeben.')
}
const { name, version, productName, displayName, main } = JSON.parse(readFileSync('package.json'))
const { version: electronVersion } = JSON.parse(readFileSync('node_modules/electron/package.json'))
const prefix = productName + '-Mac-' + arch
mkdirSync('build', { recursive: true })
mkdirSync('release', { recursive: true })
const stage = mkdtempSync('build/kit-')
const out = join(stage, prefix)
const dir = join(stage, 'source')
mkdirSync(dir)
writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version, productName, displayName, main }))
for (const path of ['dist', 'mac']) cpSync(path, join(dir, path), { recursive: true })
const [generated] = await packager({
  dir,
  out: join(stage, 'darwin'),
  name: productName,
  appVersion: version,
  appBundleId: 'de.toska.buch',
  appCategoryType: 'public.app-category.books',
  platform: 'darwin',
  arch,
  prune: false,
  asar: true,
  electronVersion,
  electronZipDir: process.env.ELECTRON_ZIP_DIR,
})
const app = 'Vorlage/' + productName + '.app'
cpSync(join(generated, productName + '.app'), join(out, app), {
  recursive: true,
  verbatimSymlinks: true,
})
cpSync('mac/Print.swift', join(out, 'Print.swift'))
cpSync('packaging/Einrichten.command', join(out, 'Einrichten.command'))
chmodSync(join(out, 'Einrichten.command'), 0o755)
const archText = arch === 'arm64' ? 'Apple-Chips' : 'Intel-Macs'
writeFileSync(
  join(out, 'Lies mich.txt'),
  [
    displayName + ' · Vorbereitung für ' + archText,
    '',
    'Der Ordner Vorlage enthält das noch nicht fertig installierte Programm.',
    'Voraussetzung ist ein Mac mit Xcode Command Line Tools einschließlich Swift.',
    'Öffne Einrichten.command im entpackten Ordner. Das Skript arbeitet lokal.',
    'Es prüft die Dateien, kompiliert die Druckhilfe und signiert die App auf deinem Mac.',
    'Anschließend wird Buch-App.dmg im Finder markiert.',
    'Öffne das Abbild und ziehe die App in den Ordner Programme.',
    'Es gibt keine Apple-Notarisierung. Bei blockiertem Paket hilft der Build aus dem Quellcode.',
    'Anleitung unter https://github.com/toska612/reference-book',
  ].join('\n'),
)
function hashFiles(path) {
  return readdirSync(join(out, path), { withFileTypes: true }).flatMap((entry) => {
    const file = join(path, entry.name)
    if (entry.isDirectory()) return hashFiles(file)
    if (!entry.isFile()) return []
    const digest = createHash('sha256')
      .update(readFileSync(join(out, file)))
      .digest('hex')
    return [digest + '  ' + file]
  })
}
writeFileSync(join(out, 'SHA256SUMS'), hashFiles('').join('\n') + '\n')
const installer = resolve('release', prefix + '.zip')
execFileSync('zip', ['-q', '-r', '-y', '-1', resolve(stage, prefix + '.zip'), prefix], { cwd: stage })
cpSync(join(stage, prefix + '.zip'), installer)
execFileSync('unzip', ['-tq', installer], { stdio: 'inherit' })
console.log(installer)
