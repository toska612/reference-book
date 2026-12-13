import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
const root = 'node_modules/'
const lines = [
  '+°ღ wiktoria¹⁷★ · Hinweise zu den mitgelieferten Komponenten',
  'Google Play-Dienste und AndroidX werden über Gradle eingebunden. Für Electron liegen die Hinweise im Programmpaket.',
]
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'))
for (const [path, pkg] of Object.entries(lock.packages)) {
  if (!path || pkg.dev || pkg.optional || !existsSync(path)) continue
  const name = path.slice(path.lastIndexOf(root) + root.length)
  lines.push(name + ' ' + pkg.version + ' · ' + pkg.license)
  const docs = readdirSync(path).filter((x) => /^(license|licence|notice)(\..*)?$/i.test(x))
  for (const file of docs) lines.push(readFileSync(path + '/' + file, 'utf8'))
}
for (const dir of ['standard_fonts', 'cmaps', 'wasm', 'iccs']) {
  const folder = root + 'pdfjs-dist/' + dir + '/'
  for (const file of readdirSync(folder).filter((n) => n.startsWith('LICENSE')))
    lines.push(file, readFileSync(folder + file, 'utf8'))
}
lines.push('Sprachdaten für Tesseract · https://github.com/tesseract-ocr/tessdata · Apache-2.0')
writeFileSync('public/engine/Lizenzen.txt', lines.join('\n\n'))
