import { PDFArray, PDFDict, PDFDocument, PDFName, PDFObjectCopier, PDFPage, PDFPageLeaf } from 'pdf-lib'
import { insertionPlan, type Insertion } from './pageOrder'

export type MergeJob = {
  base: Blob
  supplement: Blob
  entries: Insertion[]
  count: number
  extra: number
}

// A single copier preserves shared fonts, images, links and optional-content references.
function includeLayers(doc: PDFDocument, donor: PDFDocument, copier: PDFObjectCopier) {
  const key = PDFName.of('OCProperties')
  const src = donor.catalog.lookupMaybe(key, PDFDict)
  if (!src) return
  const to = doc.catalog.lookupMaybe(key, PDFDict)
  if (!to) {
    doc.catalog.set(key, copier.copy(src))
    return
  }
  function append(src: PDFDict, dst: PDFDict, name: string) {
    const key = PDFName.of(name)
    const source = src.lookupMaybe(key, PDFArray)
    if (!source) return
    const arr = dst.lookupMaybe(key, PDFArray) ?? doc.context.obj([])
    for (const obj of source.asArray()) arr.push(copier.copy(obj))
    dst.set(key, arr)
  }
  append(src, to, 'OCGs')
  const a = src.lookupMaybe(PDFName.of('D'), PDFDict)
  const b = to.lookupMaybe(PDFName.of('D'), PDFDict)
  if (a && b) for (const name of ['Order', 'ON', 'OFF', 'RBGroups', 'Locked', 'AS']) append(a, b, name)
}

export async function mergePdf(job: MergeJob, progress: (msg: string) => void) {
  const { sequence } = insertionPlan(job.count, job.extra, job.entries)
  if (sequence.length === job.count) throw Error('Wähle mindestens eine Seite aus.')
  const read = async (blob: Blob) =>
    PDFDocument.load(await blob.arrayBuffer(), { updateMetadata: false, parseSpeed: Infinity })
  const doc = await read(job.base)
  const src = await read(job.supplement)
  const before = doc.getPages()
  const extra = src.getPages()
  if (before.length !== job.count || extra.length !== job.extra)
    throw Error('Die Seitenzahl hat sich geändert. Bitte öffne die Vorschau erneut.')
  progress('Seiten einfügen …')
  const copier = PDFObjectCopier.for(src.context, doc.context)
  const refs = sequence.map((n, index) => {
    if (n > 0) return before[n - 1].ref
    const ref = copier.copy(extra[-n - 1].ref)
    const page = PDFPage.of(doc.context.lookup(ref) as PDFPageLeaf, ref, doc)
    doc.insertPage(index, page)
    return ref
  })
  includeLayers(doc, src, copier)
  const pages = doc.getPages()
  if (pages.length !== refs.length || pages.some((p, i) => p.ref !== refs[i]))
    throw Error('Die neue Reihenfolge stimmt nicht mit der Vorschau überein.')
  progress('PDF vorbereiten …')
  const bytes = await doc.save({ objectsPerTick: Infinity, updateFieldAppearances: false })
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' })
}
