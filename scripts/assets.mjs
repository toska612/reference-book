import { gunzipSync } from 'node:zlib'
import { readFileSync, writeFileSync, rmSync, mkdirSync, cpSync, readdirSync } from 'node:fs'
const out = 'public/engine/'
mkdirSync(out, { recursive: true })
const copy = (from, to) => cpSync('node_modules/' + from, out + to, { recursive: true })
for (const name of ['all.json', 'all'])
  copy('millirec/dist/char-cnn/options/' + name, 'ink/options/' + name)
for (const dir of ['standard_fonts', 'cmaps', 'wasm', 'iccs']) copy('pdfjs-dist/' + dir, dir)
copy('pdfjs-dist/legacy/build/pdf.worker.min.mjs', 'pdf.worker.min.mjs')
copy('tesseract.js/dist/worker.min.js', 'worker.min.js')
for (const x of readdirSync('node_modules/tesseract.js-core'))
  if (x.endsWith('-lstm.wasm.js')) copy('tesseract.js-core/' + x, x)
for (const lang of ['deu', 'eng']) {
  const name = lang + '.traineddata'
  writeFileSync(
    out + name,
    gunzipSync(
      readFileSync('node_modules/@tesseract.js-data/' + lang + '/4.0.0_best_int/' + name + '.gz'),
    ),
  )
  rmSync(out + name + '.gz', { force: true })
}
for (const name of [
  'inter',
  'lora',
  'dancing-script',
  'caveat',
  'cormorant-garamond',
  'playfair-display',
])
  copy('@fontsource/' + name + '/files/' + name + '-latin-400-normal.woff', name + '.woff')
