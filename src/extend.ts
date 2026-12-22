import { hash, valueOf } from './db'
import { commitExtension } from './books'
import type { MergeJob } from './mergePdf'
import type { Item, Book } from './model'
import { extendedBook, insertionPlan } from './pageOrder'
import { loadPDF, size, raster, type PDF } from './pdf'

function merge(job: MergeJob, signal: AbortSignal, progress: (message: string) => void) {
  const worker = new Worker(new URL('./merge.worker.ts', import.meta.url), { type: 'module' })
  const stop = () => worker.terminate()
  return new Promise<Blob>((resolve, reject) => {
    signal.throwIfAborted()
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    worker.onmessage = ({ data }) => {
      if (data.progress) progress(data.progress)
      else if (data.error) reject(Error(data.error))
      else resolve(data.blob)
    }
    worker.onerror = () =>
      reject(Error('Die PDF konnte nicht verarbeitet werden. Prüfe den freien Arbeitsspeicher.'))
    worker.postMessage(job)
  }).finally(stop)
}

export async function extend(
  book: Item<Book>,
  job: MergeJob,
  base: PDF,
  extra: PDF,
  signal: AbortSignal,
  progress: (message: string) => void,
) {
  const plan = insertionPlan(job.count, job.extra, job.entries)
  const blob = await merge(job, signal, progress)
  signal.throwIfAborted()
  const id = await hash(blob, (p) => {
    signal.throwIfAborted()
    progress('PDF prüfen · ' + Math.round(p * 100) + ' %')
  })
  const doc = await loadPDF(blob)
  try {
    const labels = await extra.getPageLabels()
    const updated = extendedBook(valueOf(book) as Book, id, blob.size, plan, labels ?? [])
    if (doc.numPages !== updated.count) throw Error('Die neue Seitenzahl stimmt nicht.')
    const before = await base.getOptionalContentConfig()
    const after = await doc.getOptionalContentConfig()
    for (const [key, g] of before)
      if (after.getGroup(key)?.name !== g.name)
        throw Error('Die PDF-Ebenen stimmen nicht. Das Buch bleibt unverändert.')
    // Reopen the result in the actual reader. Check each seam and the old PDF page references.
    const probes = new Set([1, doc.numPages])
    job.entries.forEach(({ from, to }, i) => {
      const first = plan.positions[i],
        last = first + to - from
      for (const n of [first - 1, first, last, last + 1]) if (n > 0 && n <= doc.numPages) probes.add(n)
    })
    for (const n of probes) {
      signal.throwIfAborted()
      const origin = plan.sequence[n - 1]
      const a = await (origin < 0 ? extra : base).getPage(Math.abs(origin))
      const b = await doc.getPage(n)
      if (
        (origin > 0 && a.ref?.num !== b.ref?.num) ||
        a.rotate !== b.rotate ||
        a.view.join() !== b.view.join()
      )
        throw Error('Eine Seite weicht von der Vorschau ab. Das Buch bleibt unverändert.')
    }
    if (plan.sequence[0] < 0) {
      const cover = await doc.getPage(1)
      updated.first = size(cover)
      updated.cover = (await raster(cover, 260 / updated.first.w)).toDataURL('image/jpeg', 0.84)
    }
    signal.throwIfAborted()
    progress('Buch speichern …')
    await commitExtension(book, updated, blob)
    return updated
  } finally {
    await doc.loadingTask.destroy().catch(() => {})
  }
}
