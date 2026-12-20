import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { type Item, type Sticker } from './model'
import { removeStickers } from './stickers'
import { Btn, Modal, failure } from './ui'

export type StickerSelection = { list: Item<Sticker>[]; setName?: string }

export function StickerRemoval({
  selection,
  cancel,
  done,
}: {
  selection: StickerSelection
  cancel: () => void
  done: (destination?: string) => void
}) {
  const { list, setName } = selection
  const [keep, setKeep] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const destination = setName === 'Eigene' ? 'Einzelsticker' : 'Eigene'
  async function confirm() {
    const target = setName && keep ? destination : undefined
    setBusy(true)
    try {
      await removeStickers(list, target)
      done(target)
    } catch (e) {
      setError(failure(e))
      setBusy(false)
    }
  }
  return (
    <Modal title={setName ? 'Sticker-Set löschen?' : 'Sticker löschen?'} close={() => !busy && cancel()}>
      <div className="form stickerRemoval">
        <div className="stickerSummary">
          <div className="row">
            {list.slice(0, 4).map((s) => (
              <img key={s.id} src={s.src} alt="" />
            ))}
            {list.length > 4 && <small>+{list.length - 4}</small>}
          </div>
          <strong>{setName ?? list[0].name}</strong>
          <small>{setName ? list.length + ' Sticker im Set' : 'Set · ' + list[0].set}</small>
        </div>
        {setName && (
          <fieldset className="bookmarkChoices">
            <legend>Was soll mit den Stickern passieren?</legend>
            <label className="check">
              <input type="radio" name="keep" checked={keep} onChange={() => setKeep(true)} />
              Behalten und nach „{destination}“ verschieben
            </label>
            <label className="check">
              <input type="radio" name="keep" checked={!keep} onChange={() => setKeep(false)} />
              Zusammen mit dem Set löschen
            </label>
          </fieldset>
        )}
        <p>Bereits platzierte Sticker in Büchern und auf Notizblättern bleiben erhalten.</p>
        {error && <p role="alert">{error}</p>}
        <div className="row wrap">
          <Btn disabled={busy} onClick={cancel}>
            Abbrechen
          </Btn>
          <i />
          <Btn className="primary" icon={Trash2} disabled={busy || !!error} onClick={confirm}>
            {setName ? (keep ? 'Nur Set löschen' : 'Set und Sticker löschen') : 'Ja, löschen'}
          </Btn>
        </div>
      </div>
    </Modal>
  )
}
