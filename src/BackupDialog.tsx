import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  ArchiveRestore,
  FolderOpen,
  ShieldCheck,
  History,
  Pause,
  Play,
  Download,
  RefreshCw,
} from 'lucide-react'
import { inspectArchive, restoreChecked, type CheckedArchive } from './archive'
import { state, db, hash } from './db'
import {
  backupLimit,
  backupReasons,
  folder,
  history,
  runBackups,
  pauseBackups,
  canSelect,
  chooseFolder,
  warningKey,
} from './backups'
import { Btn, Check, Modal, failure } from './ui'

export function useBackups() {
  const config = useLiveQuery(folder)
  const warning = useLiveQuery(() => state(warningKey))
  const [progress, report] = useState('')
  const [error, fail] = useState('')
  useEffect(() => {
    if (!config?.enabled) return
    let running = false
    const check = async () => {
      if (running || document.visibilityState !== 'visible') return
      running = true
      try {
        await runBackups('daily', report)
        fail('')
      } catch (e) {
        fail(failure(e))
      } finally {
        running = false
        report('')
      }
    }
    const timer = setTimeout(check, 12000)
    const repeat = setInterval(check, 60000)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearTimeout(timer)
      clearInterval(repeat)
      document.removeEventListener('visibilitychange', check)
    }
  }, [config?.enabled, config?.id])
  return {
    config,
    warning: warning || (config?.enabled ? error : ''),
    progress,
    clearError: () => fail(''),
  }
}

const when = (time: number) =>
  new Date(time).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })
export function Backups({
  status,
  close,
  opened,
  reading,
}: {
  status: ReturnType<typeof useBackups>
  close: () => void
  opened: (id: string) => Promise<void>
  reading: boolean
}) {
  const { config, warning, progress } = status
  const files =
    useLiveQuery(() => (config ? history(config.id) : Promise.resolve([])), [config?.id]) || []
  const [message, tell] = useState('')
  const [error, fail] = useState('')
  const [task, report] = useState('')
  const [snapshot, setSnapshot] = useState<CheckedArchive>()
  const [recover, setRecover] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const busy = !!(task || progress)
  const source = snapshot?.edits.find((r) => r.key === snapshot.book && r.value?.kind === 'book')?.value
  const present = useLiveQuery(
    async () => snapshot && (await db.heads.get(snapshot.book))?.kind === 'book',
    [snapshot],
  )
  const count = (kind: string) =>
    new Set(snapshot?.edits.filter((r) => r.value?.kind === kind).map((r) => r.key)).size
  async function act(work: () => Promise<void>) {
    if (busy) return
    tell('')
    fail('')
    report('Einen Moment …')
    try {
      await work()
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) fail(failure(e))
    } finally {
      report('')
    }
  }
  async function create(reason: 'manual' | 'beforeUpdate' | 'daily') {
    window.dispatchEvent(new Event('flush'))
    const n = await runBackups(reason, report)
    if (n) status.clearError()
    tell(
      n
        ? n === 1
          ? 'Eine ZIP geprüft und gespeichert.'
          : n + ' ZIP-Dateien geprüft und gespeichert.'
        : 'Momentan gibt es keine Bücher zu sichern.',
    )
  }
  const checkFile = (file: File) =>
    act(async () => {
      setSnapshot(undefined)
      setRecover(false)
      report('ZIP prüfen …')
      const checked = await inspectArchive(file, report)
      const saved = files.find((e) => e.name === file.name)
      if (saved && (await hash(file)) !== saved.digest)
        throw Error('Die Datei stimmt nicht mit der gespeicherten ZIP überein.')
      setSnapshot(checked)
    })
  return (
    <Modal title="Sicherungen" close={close}>
      <div className="form backupPanel">
        {(task || progress) && (
          <div role="status" className="backupBox">
            {task || progress}
          </div>
        )}
        {(error || warning) && (
          <div role="alert" className="backupBox">
            {error || warning}
          </div>
        )}
        {message && <small role="status">{message}</small>}
        {snapshot && source?.kind === 'book' ? (
          <>
            <div className="backupBox">
              <div className="row">
                <ShieldCheck size={19} />
                <strong>ZIP geprüft</strong>
              </div>
              <h3>{source.title}</h3>
              <span>
                {source.count} Seiten · {1 + snapshot.copies.length}{' '}
                {snapshot.copies.length ? 'PDF-Fassungen' : 'PDF-Fassung'}
              </span>
              <small>
                Notizblätter · {count('sheet')}　Anmerkungen · {count('mark')}
                <br />
                Lesezeichen · {count('bookmark')}　Sammlungen · {count('collection')}
              </small>
            </div>
            {reading ? (
              <p>Für die Wiederherstellung bitte zuerst zur Bibliothek zurückkehren.</p>
            ) : (
              <p>
                Die Prüfung hat nichts verändert. Beim Einlesen werden vorhandene Stände zusammengeführt.
                Bei aktivem Google Drive werden Änderungen abgeglichen.
              </p>
            )}
            {present && !reading && (
              <Check
                label="Auch gelöschte Notizblätter, Anmerkungen, Lesezeichen und Sammlungen zurückholen"
                on={recover}
                set={setRecover}
              />
            )}
            <div className="row wrap">
              <Btn
                disabled={busy}
                onClick={() => {
                  setSnapshot(undefined)
                  fail('')
                }}
              >
                Zurück
              </Btn>
              <i />
              {!reading && (
                <Btn
                  icon={ArchiveRestore}
                  disabled={busy || present === undefined}
                  className="primary"
                  onClick={() =>
                    act(async () => {
                      report('Wiederherstellen …')
                      const id = await restoreChecked(snapshot, recover)
                      await opened(id)
                    })
                  }
                >
                  Wiederherstellen
                </Btn>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="backupBox">
              <div className="row">
                <ShieldCheck size={20} />
                <strong>
                  {config
                    ? config.enabled
                      ? 'Automatik aktiv'
                      : 'Automatik pausiert'
                    : 'Automatische Sicherung'}
                </strong>
              </div>
              {config && <span>{config.name}</span>}
              <small>
                Bei geöffneter App einmal täglich nach Änderungen. Je Buch bleiben die letzten{' '}
                {backupLimit} ZIP-Dateien dieses Geräts im gewählten Ordner. Ältere werden nach
                erfolgreicher Prüfung entfernt.
              </small>
              <small>
                Die Dateien enthalten deine Bücher und Notizen unverschlüsselt. Wähle einen privaten
                Ordner außerhalb der App.
              </small>
              {canSelect() ? (
                <div className="row wrap">
                  <Btn
                    icon={FolderOpen}
                    disabled={busy}
                    className={config ? '' : 'primary'}
                    onClick={() =>
                      act(async () => {
                        if (await chooseFolder()) await create('manual')
                      })
                    }
                  >
                    {config ? 'Ordner wechseln' : 'Ordner wählen und sichern'}
                  </Btn>
                  {config && (
                    <Btn
                      icon={config.enabled ? Pause : Play}
                      disabled={busy}
                      onClick={() =>
                        act(async () => {
                          await pauseBackups(config.enabled)
                          if (!config.enabled) await runBackups('daily', report)
                        })
                      }
                    >
                      {config.enabled ? 'Pausieren' : 'Fortsetzen'}
                    </Btn>
                  )}
                </div>
              ) : (
                <small>
                  Die Ordnerwahl ist in den installierten Apps verfügbar. Im Buch kannst du jederzeit
                  über „Menü → ZIP-Sicherung“ speichern.
                </small>
              )}
            </div>
            {config && (
              <div className="row wrap">
                <Btn
                  icon={Download}
                  className="primary"
                  disabled={busy}
                  onClick={() => act(() => create('manual'))}
                >
                  Jetzt sichern
                </Btn>
                <Btn icon={RefreshCw} disabled={busy} onClick={() => act(() => create('beforeUpdate'))}>
                  Vor Update sichern
                </Btn>
              </div>
            )}
            <Btn icon={ArchiveRestore} disabled={busy} onClick={() => picker.current?.click()}>
              ZIP prüfen und wiederherstellen
            </Btn>
            <input
              hidden
              ref={picker}
              type="file"
              aria-label="ZIP zur Prüfung"
              accept=".zip,application/zip"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void checkFile(file)
              }}
            />
            {!!files.length && (
              <>
                <div className="row">
                  <History size={17} />
                  <strong>Zuletzt gesichert</strong>
                </div>
                <div className="backupList">
                  {files.map((item) => (
                    <details key={item.name}>
                      <summary>
                        {item.title}
                        <small>
                          {when(item.time)} · {backupReasons[item.reason]}
                        </small>
                      </summary>
                      <small>{item.name}</small>
                      <small>
                        Version {item.version} ·{' '}
                        {Math.max(0.01, item.bytes / 1048576).toLocaleString('de-DE', {
                          maximumFractionDigits: 2,
                        })}{' '}
                        MB
                      </small>
                    </details>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
