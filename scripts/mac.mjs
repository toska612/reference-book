import { execFileSync } from 'node:child_process'
import { mkdirSync, cpSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { packager } from '@electron/packager'
import { join, resolve } from 'node:path'

const mac = process.platform === 'darwin'
const smoke = process.argv.includes('--linux-smoke') && process.platform === 'linux'
if (!mac && !smoke) throw Error('Auf einem Mac mit Xcode Command Line Tools ausführen.')
const arch =
  mac && process.argv.includes('--package') ? process.env.MAC_ARCH || process.arch : process.arch
if (!['arm64', 'x64'].includes(arch)) throw Error('MAC_ARCH muss arm64 oder x64 sein.')
const swiftTarget = (arch === 'arm64' ? 'arm64' : 'x86_64') + '-apple-macos13.0'
mkdirSync('build', { recursive: true })
const run = (bin, args) => execFileSync(bin, args, { stdio: 'inherit' })
if (mac)
  run('xcrun', ['swiftc', '-O', '-target', swiftTarget, 'mac/Print.swift', '-o', 'build/BuchPrint'])
if (process.argv.includes('--package') || smoke) {
  const stage = mkdtempSync('build/stage-')
  const { name, version, productName, displayName, main } = JSON.parse(readFileSync('package.json'))
  const { version: electronVersion } = JSON.parse(readFileSync('node_modules/electron/package.json'))
  writeFileSync(
    join(stage, 'package.json'),
    JSON.stringify({ name, version, productName, displayName, main }),
  )
  for (const path of ['dist', 'mac']) cpSync(path, join(stage, path), { recursive: true })
  const [output] = await packager({
    dir: stage,
    name: productName,
    appVersion: version,
    appBundleId: 'de.toska.buch',
    appCategoryType: 'public.app-category.books',
    platform: process.platform,
    arch,
    overwrite: true,
    out: 'release',
    prune: false,
    asar: true,
    electronVersion,
    electronZipDir: process.env.ELECTRON_ZIP_DIR,
    extraResource: mac ? [resolve('build/BuchPrint')] : [],
  })
  if (mac) {
    const app = join(output, productName + '.app')
    run('plutil', [
      '-replace',
      'CFBundleDisplayName',
      '-string',
      displayName,
      join(app, 'Contents', 'Info.plist'),
    ])
    run('codesign', ['--force', '--deep', '--sign', '-', app])
    run('codesign', ['--verify', '--deep', '--strict', app])
    run('hdiutil', [
      'create',
      '-ov',
      '-format',
      'UDZO',
      '-volname',
      displayName,
      '-srcfolder',
      output,
      'release/' + productName + '-' + arch + '.dmg',
    ])
  }
  console.log(output)
}
