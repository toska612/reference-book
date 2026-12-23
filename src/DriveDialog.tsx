import { useEffect, useState, useRef } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Cloud, RefreshCw, Unplug } from 'lucide-react'
import Dexie from 'dexie'
import { db, save, type Revision } from './db'
import { authorize, reconcile } from './sync'
import { Btn, Modal, failure, usePref } from './ui'
import { call } from './native'
export function useSync() {
  const [enabled, set] = usePref('drive-on', false),
    [last, syncedAt] = usePref('drive-last', 0),
    [msg, status] = useState(''),
    [error, fail] = useState(''),
    [info, about] = useState('')
  const [online, connect] = useState(navigator.onLine),
    [busy, wait] = useState(false)
  const pending = useLiveQuery(() => db.pending.count()) || 0
  const conflicts =
    useLiveQuery(() =>
      db.heads
        .where('kind')
        .noneOf(['position', 'ocr'])
        .filter((h) => h.versions.length > 1)
        .toArray(),
    ) || []
  const active = useRef<AbortController | null>(null)
  async function run(client?: string, secret?: string) {
    if (active.current) return
    if (!navigator.onLine) {
      fail('Offline. Alle Änderungen bleiben lokal.')
      return
    }
    active.current = new AbortController()
    const signal = active.current.signal
    status('Wird synchronisiert')
    wait(true)
    fail('')
    try {
      const { drive, info } = await authorize(signal, client, secret)
      if (signal.aborted) return
      set(true)
      about(
        (info.email || 'Google Drive') +
          ' · ' +
          (info.usage / 1073741824).toFixed(2) +
          ' GB belegt' +
          (info.limit ? ' von ' + (info.limit / 1073741824).toFixed(1) + ' GB' : ''),
      )
      await reconcile(drive)
      if (signal.aborted) return
      syncedAt(Date.now())
      status('Synchronisiert')
    } catch (e) {
      if (!signal.aborted) {
        fail(failure(e))
        status('Lokal gespeichert')
      }
    } finally {
      wait(false)
      active.current = null
    }
  }
  async function disconnect() {
    active.current?.abort()
    set(false)
    syncedAt(0)
    status('')
    about('')
    fail('')
    await call('disconnect')
  }
  useEffect(() => {
    const again = () => {
      connect(navigator.onLine)
      if (enabled && navigator.onLine && document.visibilityState === 'visible') void run()
    }
    window.addEventListener('online', again)
    window.addEventListener('offline', again)
    document.addEventListener('visibilitychange', again)
    const t = setInterval(again, 120000)
    if (enabled) again()
    return () => {
      window.removeEventListener('online', again)
      window.removeEventListener('offline', again)
      document.removeEventListener('visibilitychange', again)
      clearInterval(t)
    }
  }, [enabled])
  useEffect(() => {
    if (!enabled) return
    let t: ReturnType<typeof setTimeout>
    const observe = (changes: Record<string, unknown>) => {
      if (Object.keys(changes).some((k) => k.includes('/pending/'))) {
        clearTimeout(t)
        t = setTimeout(() => void run(), 3500)
      }
    }
    Dexie.on('storagemutated', observe)
    return () => {
      clearTimeout(t)
      Dexie.on.storagemutated.unsubscribe(observe)
    }
  }, [enabled])
  return {
    info,
    last,
    enabled,
    busy,
    run,
    disconnect,
    error,
    conflicts,
    pending,
    status: !online
      ? 'Offline'
      : busy
        ? 'Wird synchronisiert'
        : enabled && error
          ? 'Abgleich prüfen'
          : pending || !enabled
            ? 'Lokal gespeichert'
            : msg || 'Lokal gespeichert',
  }
}
function summary(rev: Revision) {
  const v = rev.value
  if (!v) return 'Gelöscht'
  if (v.kind === 'book')
    return [
      v.title,
      v.count + ' Seiten',
      v.edition ? 'Erweiterte PDF' : 'Ursprüngliche PDF',
      v.trashedAt ? 'Im Papierkorb' : 'In der Bibliothek',
    ].join(' · ')
  if (v.kind === 'mark')
    return (
      v.tool + ' · Seite ' + v.page + ' · ' + (v.text || [v.x, v.y, v.w, v.h].map(Math.round).join(', '))
    )
  if (v.kind === 'sheet') return v.name + ' · ' + v.text
  return JSON.stringify(v, (k, val) => (['src', 'cover', 'image'].includes(k) ? undefined : val), 2)
}
export function DriveDialog({ s, close }: { s: ReturnType<typeof useSync>; close: () => void }) {
  const [id, client] = useState(''),
    [password, secret] = useState('')
  return (
    <Modal title="Google Drive" close={close}>
      <div className="form">
        <p>
          {s.status} · {s.pending} lokale Änderungen ausstehend
        </p>
        {s.enabled && s.last > 0 && (
          <small>
            Letzter erfolgreicher Abgleich auf diesem Gerät ·{' '}
            {new Date(s.last).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })}
          </small>
        )}
        {s.info && <p>{s.info}</p>}
        <p>
          Der Abgleich überträgt alle Bücher und Notizen in den privaten App-Ordner deines Google-Kontos.
          Auf beiden Geräten dasselbe Konto verwenden.
        </p>
        {(window.mac || window.buch) && !s.enabled && (
          <details>
            <summary>Erste Verbindung einrichten</summary>
            <p>
              Aktiviere die Drive API in deinem Google-Cloud-Projekt. Lege dort je einen Zugang für
              Desktop und Android an. Für Android brauchst du den Paketnamen de.toska.buch und den
              SHA-1-Fingerabdruck deiner App-Signatur.
            </p>
            <p>
              Bewahre zuerst eine ZIP-Sicherung auf. Teste den Abgleich in einer leeren Bibliothek mit
              einem kleinen Buch. Nach dem Wechsel zuerst auf dem bisherigen Gerät und danach auf dem
              zweiten Gerät synchronisieren.
            </p>
          </details>
        )}
        {window.mac && !s.enabled && (
          <>
            <input
              aria-label="Client-ID"
              placeholder="Desktop Client-ID"
              value={id}
              onChange={(e) => client(e.target.value)}
            />
            <input
              autoComplete="off"
              type="password"
              placeholder="Desktop-Clientschlüssel"
              value={password}
              onChange={(e) => secret(e.target.value)}
            />
          </>
        )}
        {!window.mac && !window.buch ? (
          <p>Die Anmeldung ist in der installierten App verfügbar. Die lokale Arbeit bleibt möglich.</p>
        ) : (
          <Btn
            icon={s.enabled ? RefreshCw : Cloud}
            className="primary"
            disabled={s.busy}
            onClick={() => s.run(s.enabled ? undefined : id, password)}
          >
            {s.enabled ? 'Jetzt synchronisieren' : 'Verbinden und abgleichen'}
          </Btn>
        )}
        {s.enabled && (
          <Btn icon={Unplug} onClick={() => s.disconnect()}>
            Lokal abmelden
          </Btn>
        )}
        {s.error && <p role="alert">{s.error}</p>}
        {s.conflicts.map((h) => (
          <section className="entry" key={h.key}>
            <h3>Gleichzeitige Änderungen</h3>
            <p>Beide Stände bleiben erhalten, bis du eine Fassung auswählst.</p>
            {h.versions.map((v) => (
              <div key={v.rev}>
                <small>
                  {new Date(v.time).toLocaleString('de-DE')} · {v.rev.slice(0, 6)}
                </small>
                <pre>{summary(v)}</pre>
                <Btn
                  onClick={() => {
                    if (confirm('Diese Fassung für beide Geräte übernehmen?'))
                      void save(h.book, h.key, v.value, true)
                  }}
                >
                  Diese Fassung übernehmen
                </Btn>
              </div>
            ))}
          </section>
        ))}
      </div>
    </Modal>
  )
}
