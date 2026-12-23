import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Layers, Minus, Plus, Check, NotebookPen } from 'lucide-react'
import { db, items, displayHeads } from './db'
import { type Book, type Collection, type Item, type Sheet } from './model'
import { assignSheet, chooseSheets, collectionSheets } from './collectionNotes'
import { FilterSearch } from './FilterSearch'
import { contains, emptyFilter } from './searchTerms'
import { Btn, Modal, failure } from './ui'
import type { Workspace } from './workspace'

export function SheetCollections({
  book,
  sheet,
  close,
}: {
  book: Item<Book>
  sheet: Item<Sheet>
  close: () => void
}) {
  const collections = useLiveQuery(
    async () =>
      items<Collection>(
        displayHeads(
          await db.heads.where('[book+kind]').equals([book.id, 'collection']).toArray(),
          book,
        ),
        'collection',
      ).sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true })),
    [book],
  )
  const [name, setName] = useState('')
  const [filter, setFilter] = useState(emptyFilter)
  const matches = collections?.filter((c) => contains(c.name, filter))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function change(target: { id: string } | { name: string }, include: boolean) {
    setBusy(true)
    setError('')
    try {
      await assignSheet(book.id, target, sheet.id, include)
      if (!('id' in target)) {
        setName('')
        setFilter(emptyFilter)
      }
    } catch (e) {
      setError(failure(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="Sammlungen für dieses Blatt" close={close}>
      <div className="form sheetCollections">
        <div className="row sheetInfo">
          <NotebookPen size={21} />
          <div>
            <strong>{sheet.name}</strong>
            <small>PDF-Seite {sheet.page}</small>
          </div>
        </div>
        <small>
          Beim Hinzufügen kommt die Buchseite mit. Beim Entfernen bleiben Seite und Originalblatt
          erhalten.
        </small>
        <FilterSearch
          label="Sammlungen durchsuchen"
          placeholder="Sammlungen durchsuchen …"
          filter={filter}
          set={setFilter}
        />
        {/* Size the list from the unfiltered set so the centered dialog stays still while typing. */}
        <div
          className="scrollList"
          style={{ minHeight: `min(39dvh, ${52 * (collections?.length || 1) + 2}px)` }}
        >
          {matches?.map((c) => {
            const included = collectionSheets(c, [sheet]).length > 0
            return (
              <Btn
                key={c.id}
                icon={Layers}
                active={included}
                disabled={busy}
                label={
                  included
                    ? 'Blatt aus „' + c.name + '“ entfernen'
                    : 'Blatt zu „' + c.name + '“ hinzufügen'
                }
                onClick={() => change(c, !included)}
              >
                <span>{c.name}</span>
                {included ? <Minus size={17} /> : <Plus size={17} />}
              </Btn>
            )
          })}
          {matches?.length === 0 && (
            <p role="status">
              {collections?.length ? 'Keine passende Sammlung.' : 'Noch keine Sammlungen.'}
            </p>
          )}
        </div>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            if (name.trim() && !busy) void change({ name }, true)
          }}
        >
          <input
            aria-label="Neue Sammlung"
            placeholder="Neue Sammlung …"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Btn
            type="submit"
            icon={Plus}
            label="Sammlung mit diesem Blatt erstellen"
            disabled={!name.trim() || busy}
          />
        </form>
        {error && <p role="alert">{error}</p>}
        <Btn className="primary" icon={Check} disabled={busy} onClick={close}>
          Fertig
        </Btn>
      </div>
    </Modal>
  )
}

export function CollectionSheetPicker({ r, close }: { r: Workspace; close: () => void }) {
  const [chosen, setChosen] = useState(
    () => new Set(collectionSheets(r.draft!, r.allSheets).map((s) => s.id)),
  )
  const [filter, setFilter] = useState(emptyFilter)
  const list = r.allSheets.filter((s) =>
    contains([s.name, s.text, r.printed(s.page), s.page].join(' '), filter),
  )
  return (
    <Modal title="Notizblätter auswählen" close={close}>
      <div className="form sheetCollections">
        <small>
          Alle Blätter der gewählten Seiten sind zunächst dabei. Wählst du ein weiteres Blatt aus, kommt
          seine Buchseite dazu.
        </small>
        <FilterSearch
          label="Notizblätter durchsuchen"
          placeholder="Titel, Text oder Seite …"
          filter={filter}
          set={setFilter}
        />
        <div className="scrollList">
          {list.map((s) => (
            <label key={s.id} className="check sheetInfo">
              <input
                type="checkbox"
                checked={chosen.has(s.id)}
                onChange={(e) => {
                  const next = new Set(chosen)
                  if (e.target.checked) next.add(s.id)
                  else next.delete(s.id)
                  setChosen(next)
                }}
              />
              <span>
                <strong>{s.name}</strong>
                <small>
                  S. {r.printed(s.page)}
                  {s.text.trim() && ' · ' + s.text.trim().slice(0, 68)}
                </small>
              </span>
            </label>
          ))}
          {!list.length && <p>Keine passenden Notizblätter.</p>}
        </div>
        <div className="row wrap">
          <small>{chosen.size} ausgewählt</small>
          <i />
          <Btn onClick={close}>Abbrechen</Btn>
          <Btn
            className="primary"
            icon={Check}
            onClick={() => {
              r.setDraft((d) => d && { ...d, ...chooseSheets(d, r.allSheets, chosen) })
              close()
            }}
          >
            Übernehmen
          </Btn>
        </div>
      </div>
    </Modal>
  )
}
