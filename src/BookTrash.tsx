import { useState } from 'react'
import { ArchiveRestore, Trash2, RotateCcw } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './db'
import { setTrashed, purgeBook } from './books'
import type { Book, Item } from './model'
import { Btn, Modal, failure } from './ui'

type Action = 'trash' | 'restore' | 'purge'
export function BookTrash({
  books,
  selected,
  close,
  done,
}: {
  books: Item<Book>[]
  selected?: Item<Book>
  close: () => void
  done: (book: Item<Book>, message: string) => void
}) {
  const [destroy, select] = useState<Item<Book>>()
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const book = selected ?? destroy
  const counts = useLiveQuery(
    async () =>
      book
        ? Promise.all(
            ['mark', 'sheet', 'bookmark', 'collection'].map((kind) =>
              db.heads.where('[book+kind]').equals([book.id, kind]).count(),
            ),
          )
        : undefined,
    [book?.id],
  )
  async function change(b: Item<Book>, action: Action) {
    if (busy) return
    wait(true)
    fail('')
    try {
      if (action === 'purge') await purgeBook(b)
      else await setTrashed(b, action === 'trash')
      done(
        b,
        action === 'trash'
          ? 'In den Papierkorb verschoben.'
          : action === 'purge'
            ? 'Endgültig aus der Bibliothek gelöscht.'
            : 'Buch wiederhergestellt.',
      )
    } catch (e) {
      fail(failure(e))
      wait(false)
    }
  }
  function cancel() {
    if (!busy) {
      if (destroy) {
        select(undefined)
        fail('')
      } else close()
    }
  }
  return (
    <Modal
      title={selected ? 'Buch löschen?' : destroy ? 'Buch endgültig löschen?' : 'Papierkorb'}
      close={cancel}
    >
      <div className="form bookTrash">
        {book ? (
          <>
            <div className="bookSummary">
              <img className="cover" src={book.cover} alt="" />
              <div>
                <h3>{book.title}</h3>
                <p>{book.count} Seiten</p>
                {counts && (
                  <small>
                    Einträge im Buch
                    <br />
                    Anmerkungen · {counts[0]}　Notizblätter · {counts[1]}
                    <br />
                    Lesezeichen · {counts[2]}　Sammlungen · {counts[3]}
                  </small>
                )}
              </div>
            </div>
            {destroy ? (
              <p>
                Alle Buchfassungen und zugehörigen Einträge werden aus der App gelöscht. Mit dem nächsten
                Abgleich gilt das auch für verbundene Geräte. Frühere Drive-Dateien und externe
                Sicherungen bleiben erhalten. Dieser Schritt lässt sich im Papierkorb nicht rückgängig
                machen.
              </p>
            ) : (
              <p>
                Alle Buchfassungen und Einträge kommen zusammen in den Papierkorb. Du kannst sie dort
                wiederherstellen. Deine PDF außerhalb der App bleibt erhalten.
              </p>
            )}
            <div className="row wrap">
              <i />
              <Btn onClick={cancel} disabled={busy}>
                Abbrechen
              </Btn>
              <Btn
                icon={Trash2}
                className="primary"
                disabled={busy}
                onClick={() => change(book, destroy ? 'purge' : 'trash')}
              >
                {destroy ? 'Endgültig löschen' : 'In den Papierkorb'}
              </Btn>
            </div>
          </>
        ) : books.length === 0 ? (
          <div className="emptySlot">
            <ArchiveRestore />
            Dein Papierkorb ist leer.
          </div>
        ) : (
          <>
            <p>Hier bleiben Bücher mit allen Notizen erhalten, bis du sie endgültig löschst.</p>
            {books.map((b) => (
              <div className="bookSummary" key={b.id}>
                <img className="cover" src={b.cover} alt="" />
                <div>
                  <strong>{b.title}</strong>
                  <small>
                    {b.count} Seiten · {new Date(b.trashedAt!).toLocaleDateString('de-DE')}
                  </small>
                  <div className="row wrap">
                    <Btn icon={RotateCcw} disabled={busy} onClick={() => change(b, 'restore')}>
                      Wiederherstellen
                    </Btn>
                    <Btn
                      icon={Trash2}
                      disabled={busy}
                      label={'Endgültig löschen · ' + b.title}
                      onClick={() => select(b)}
                    />
                  </div>
                </div>
              </div>
            ))}
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </Modal>
  )
}
