import { execFileSync } from 'node:child_process'
import { mkdirSync, cpSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { packager } from '@electron/packager'
import { join, resolve } from 'node:path'

const mac = process.platform === 'darwin'
const smoke = process.argv.includes('--linux-smoke') && process.platform === 'linux'
if (!mac && !smoke) throw Error('Auf einem Mac mit Xcode Command Line Tools ausführen.')
mkdirSync('build', { recursive: true })
const run = (bin, args) => execFileSync(bin, args, { stdio: 'inherit' })
if (mac) run('xcrun', ['swiftc', '-O', 'mac/Print.swift', '-o', 'build/BuchPrint'])
if (process.argv.includes('--package') || smoke) {
  const stage = mkdtempSync('build/stage-')
  const { name, version, productName, main } = JSON.parse(readFileSync('package.json'))
  const { version: electronVersion } = JSON.parse(readFileSync('node_modules/electron/package.json'))
  writeFileSync(join(stage, 'package.json'), JSON.stringify({ name, version, productName, main }))
  for (const path of ['dist', 'mac']) cpSync(path, join(stage, path), { recursive: true })
  const [output] = await packager({
    dir: stage,
    name: productName,
    appVersion: version,
    appBundleId: 'de.toska.buch',
    appCategoryType: 'public.app-category.books',
    platform: process.platform,
    arch: process.arch,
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
    run('codesign', ['--force', '--deep', '--sign', '-', app])
    run('codesign', ['--verify', '--deep', '--strict', app])
    run('hdiutil', [
      'create',
      '-ov',
      '-format',
      'UDZO',
      '-volname',
      productName,
      '-srcfolder',
      output,
      'release/' + productName + '-' + process.arch + '.dmg',
    ])
  }
  console.log(output)
}
