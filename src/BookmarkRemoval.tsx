import { useState } from 'react'
import { Bookmark, Trash2 } from 'lucide-react'
import type { Item, Bookmark as BookmarkData } from './model'
import { Btn, Modal, alertError } from './ui'

export function BookmarkRemoval({
  bookmarks,
  ids,
  printed,
  close,
  remove,
}: {
  bookmarks: Item<BookmarkData>[]
  ids: string[]
  printed: (page: number) => string
  close: () => void
  remove: (item: Item<BookmarkData>) => Promise<unknown>
}) {
  const list = bookmarks.filter((b) => ids.includes(b.id))
  const [id, pick] = useState(ids.length === 1 ? ids[0] : '')
  const chosen = list.find((b) => b.id === id)
  return (
    <Modal title="Lesezeichen auf dieser Seite entfernen?" close={close}>
      <div className="form">
        {list.length === 0 ? (
          <p>Dieses Lesezeichen wurde bereits entfernt.</p>
        ) : ids.length > 1 ? (
          <fieldset className="bookmarkChoices">
            <legend>Lesezeichen auswählen</legend>
            {list.map((b, i) => (
              <label key={b.id} className="check">
                <input type="radio" name="bookmark" checked={id === b.id} onChange={() => pick(b.id)} />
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
          <p>
            {list[0].name === 'S. ' + printed(list[0].page)
              ? 'Seite ' + printed(list[0].page)
              : list[0].name + ' · Seite ' + printed(list[0].page)}
          </p>
        )}
        <div className="row wrap">
          <Btn onClick={close}>Abbrechen</Btn>
          <i />
          <Btn
            className="primary"
            icon={Trash2}
            disabled={!chosen}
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
