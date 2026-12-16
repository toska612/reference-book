import { useState } from 'react'
import { Bookmark, Check, Trash2 } from 'lucide-react'
import type { Item, Bookmark as BookmarkData } from './model'
import { Btn, Modal, alertError } from './ui'

export function BookmarkRemoval({
  bookmarks,
  ids,
  printed,
  close,
  rename,
  remove,
}: {
  bookmarks: Item<BookmarkData>[]
  ids: string[]
  printed: (page: number) => string
  close: () => void
  rename: (item: Item<BookmarkData>) => Promise<unknown>
  remove: (item: Item<BookmarkData>) => Promise<unknown>
}) {
  const list = bookmarks.filter((b) => ids.includes(b.id))
  const [id, pick] = useState(ids.length === 1 ? ids[0] : '')
  const [draft, setDraft] = useState<string>()
  const chosen = list.find((b) => b.id === id)
  const name = draft ?? chosen?.name ?? ''
  const changed = !!chosen && name.trim() !== chosen.name
  return (
    <Modal
      title={changed ? 'Lesezeichen umbenennen' : 'Lesezeichen auf dieser Seite entfernen?'}
      close={close}
    >
      <div className="form">
        {list.length === 0 ? (
          <p>Dieses Lesezeichen wurde bereits entfernt.</p>
        ) : ids.length > 1 ? (
          <fieldset className="bookmarkChoices">
            <legend>Lesezeichen auswählen</legend>
            {list.map((b, i) => (
              <label key={b.id} className="check">
                <input
                  type="radio"
                  name="bookmark"
                  checked={id === b.id}
                  onChange={() => {
                    pick(b.id)
                    setDraft(undefined)
                  }}
                />
                <Bookmark size={16} color={b.color} fill={b.color} />
                <span>
                  {i + 1} · {b.name}
                  <small>
                    Seite {printed(b.page)} · Position {Math.round(b.y)} pt
                  </small>
                </span>
              </label>
            ))}
          </fieldset>
        ) : (
          <div className="row">
            <Bookmark size={16} color={list[0].color} fill={list[0].color} />
            Seite {printed(list[0].page)}
          </div>
        )}
        {chosen && (
          <form
            className="bookmarkRename row wrap"
            onSubmit={(event) => {
              event.preventDefault()
              if (changed && name.trim())
                void rename({ ...chosen, name: name.trim() })
                  .then(close)
                  .catch(alertError)
            }}
          >
            <label>
              Name des Lesezeichens
              <input value={name} onChange={(e) => setDraft(e.target.value)} />
            </label>
            <Btn type="submit" className="primary" icon={Check} disabled={!changed || !name.trim()}>
              Namen speichern
            </Btn>
          </form>
        )}
        <div className="row wrap">
          <Btn onClick={close}>Abbrechen</Btn>
          <i />
          <Btn
            className={changed ? undefined : 'primary'}
            icon={Trash2}
            disabled={!chosen || changed}
            onClick={async () => {
              if (chosen) {
                await remove(chosen).then(close).catch(alertError)
              }
            }}
          >
            Ja, entfernen
          </Btn>
        </div>
      </div>
    </Modal>
  )
}
