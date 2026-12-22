import { useEffect, useRef, useState } from 'react'
import { db, pageKey } from './db'
import type { Book, IndexPage, Item } from './model'
import { indexOne, type PDF } from './pdf'
import { matches, type Hit, type Query } from './text'
import { failure } from './ui'

// Read a snapshot in small batches. While indexing a large book, merge just
// the newly indexed pages instead of restarting the whole search every ten pages.
export function usePageSearch(book: Item<Book>, query: Query, list: number[], pdf?: PDF) {
  const [results, setResults] = useState<Hit[]>([])
  const [selected, select] = useState<Hit>()
  const [status, report] = useState('')
  const indexed = useRef<((n: number, row: IndexPage) => void) | undefined>(undefined)
  useEffect(() => {
    report('')
    setResults([])
    select(undefined)
    if (!query.q.trim() || !list.length) return
    const controller = new AbortController()
    const { signal } = controller
    const found = new Map<number, Hit[]>()
    const read = new Set<number>()
    let refresh: ReturnType<typeof setTimeout> | undefined
    function update() {
      clearTimeout(refresh)
      refresh = undefined
      setResults(list.flatMap((n) => found.get(n) ?? []))
    }
    function add(n: number, row: IndexPage) {
      const hits = matches({ ...row, page: n }, query)
      if (!hits.length && !found.has(n)) return
      found.set(n, hits)
      refresh ??= setTimeout(update, 160)
    }
    indexed.current = (n, row) => {
      if (read.has(n)) add(n, row)
    }
    async function run() {
      let blank = 0,
        scanned = 0,
        updated = 0
      for (let i = 0; i < list.length; i += 24) {
        signal.throwIfAborted()
        const chunk = list.slice(i, i + 24)
        const known = await db.pages.bulkGet(chunk.map((n) => pageKey(book, n)))
        for (const [j, n] of chunk.entries()) {
          signal.throwIfAborted()
          let row = known[j]
          // The extension preview has no background indexer. Fill only missing
          // PDF text, leaving existing OCR and all user data alone.
          if (!row && pdf) {
            const p = await pdf.getPage(n)
            try {
              row = await indexOne(book, p, undefined, false, signal)
            } finally {
              p.cleanup()
            }
          }
          signal.throwIfAborted()
          read.add(n)
          if (row) add(n, row)
          if (!row?.words.length) blank++
          scanned++
          if (performance.now() - updated > 220 && scanned < list.length) {
            updated = performance.now()
            report('Durchsuche ' + scanned + ' / ' + list.length)
          }
        }
      }
      if (refresh !== undefined) update()
      report(pdf && blank ? blank + ' Seiten ohne Text. OCR ist im Lesefenster verfügbar.' : '')
    }
    const timer = setTimeout(
      () =>
        void run().catch((e) => {
          if (!signal.aborted) report(failure(e))
        }),
      150,
    )
    return () => {
      indexed.current = undefined
      controller.abort()
      clearTimeout(timer)
      clearTimeout(refresh)
    }
  }, [query, list, pdf, book.id])
  return { results, hit: selected ? results.indexOf(selected) : -1, select, status, indexed }
}
