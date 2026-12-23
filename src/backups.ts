import { archive } from './archive'
import { current, db, hash, setState, state } from './db'
import { uid } from './model'
import { call, output } from './native'
import { version } from '../package.json'

export const backupLimit = 7
export const backupReasons = {
  daily: 'Tagessicherung',
  manual: 'Manuell',
  change: 'Vor Buchänderung',
  beforeUpdate: 'Vor App-Update',
  upgrade: 'Nach App-Update',
}
type Reason = keyof typeof backupReasons
export type BackupEntry = {
  book: string
  title: string
  name: string
  time: number
  bytes: number
  reason: Reason
  digest: string
  revision: string
  version: string
}
type Folder = { name: string; id: string }
type Config = Folder & { enabled: boolean }
export type Target = {
  write: (file: Blob, entry: BackupEntry) => Promise<void>
  retire: (entry: BackupEntry) => Promise<void>
}

const setting = 'backup:folder'
export const warningKey = 'backup:warning'
const historyKey = (folder: string) => 'backup:files:' + folder
export async function folder(): Promise<Config | undefined> {
  const json = await state(setting)
  return json && JSON.parse(json)
}
export async function history(id: string): Promise<BackupEntry[]> {
  return JSON.parse((await state(historyKey(id))) || '[]')
}

type WebPicker = {
  showDirectoryPicker?: (options: { mode: 'readwrite' }) => Promise<FileSystemDirectoryHandle>
}
const native = () => !!(window.mac || window.buch)
export const canSelect = () => native() || !!(window as WebPicker).showDirectoryPicker

export async function chooseFolder() {
  let selected: Folder
  let directory: FileSystemDirectoryHandle | undefined
  if (native()) {
    const json = await call('chooseBackups')
    if (!json) return false
    selected = JSON.parse(json)
  } else {
    const browser = window as WebPicker
    if (!browser.showDirectoryPicker) throw Error('Bitte die installierte App verwenden.')
    directory = await browser.showDirectoryPicker({ mode: 'readwrite' })
    const previous = await db.state.get(setting)
    const same = previous?.directory && (await directory.isSameEntry(previous.directory))
    selected = { name: directory.name, id: same ? JSON.parse(previous.data).id : uid() }
  }
  await db.state.put({ id: setting, data: JSON.stringify({ ...selected, enabled: true }), directory })
  return true
}
export async function pauseBackups(pause: boolean) {
  const config = await folder()
  if (!config) return
  await db.state.update(setting, { data: JSON.stringify({ ...config, enabled: !pause }) })
  if (pause) await db.state.delete(warningKey)
}

// All storage providers verify the new file before we rotate any previous copy.
export function webTarget(dir: FileSystemDirectoryHandle): Target {
  return {
    async write(file, entry) {
      const handle = await dir.getFileHandle(entry.name, { create: true })
      if ((await handle.getFile()).size)
        throw Error('In diesem Ordner ist der Dateiname schon vergeben.')
      const stream = await handle.createWritable()
      try {
        await stream.write(file)
        await stream.close()
      } catch (e) {
        await stream.abort().catch(() => {})
        throw e
      }
      if ((await hash(await handle.getFile())) !== entry.digest)
        throw Error('Die neue ZIP ist unvollständig.')
    },
    async retire({ name, digest }) {
      try {
        const handle = await dir.getFileHandle(name)
        if ((await hash(await handle.getFile())) === digest) await dir.removeEntry(name)
      } catch (e) {
        if (!(e instanceof DOMException && e.name === 'NotFoundError')) throw e
      }
    },
  }
}
async function targetFor(config: Config): Promise<Target> {
  if (native())
    return {
      write: (file, entry) =>
        output(file, entry.name, 'backup', { folder: config.id, digest: entry.digest }),
      async retire({ name, digest }) {
        await call('retireBackup', { folder: config.id, name, digest })
      },
    }
  const dir = (await db.state.get(setting))?.directory
  if (!dir) throw Error('Bitte den Sicherungsordner erneut auswählen.')
  return webTarget(dir)
}
const dayOf = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((n) => String(n).padStart(2, '0'))
    .join('-')
const filePattern = /^Buch-[a-zA-Z0-9ÄÖÜäöüß _-]+-[0-9a-f]{32}\.zip$/
export async function saveCopies(
  id: string,
  target: Target,
  reason: Reason,
  report: (s: string) => void,
  only?: string,
  now = new Date(),
) {
  const records = only
    ? [await db.heads.get(only)]
    : await db.heads.where('kind').equals('book').toArray()
  let log = await history(id)
  let written = 0
  const errors: string[] = []
  for (const head of records) {
    const book = current(head)
    if (!head || book?.kind !== 'book' || book.trashedAt) {
      if (only) throw Error('Das Buch ist nicht verfügbar.')
      continue
    }
    const key = head.key
    try {
      // Capture before the ZIP snapshot. A concurrent edit remains due even if it
      // arrives while the target volume is writing a large PDF.
      const revision = JSON.stringify([await state('changed:' + key), await state('changed:*')])
      const last = log.find((e) => e.book === key)
      const upgrading = last && last.version !== version
      if (
        reason === 'daily' &&
        !upgrading &&
        last &&
        (last.revision === revision || dayOf(new Date(last.time)) === dayOf(now))
      )
        continue
      report('Sichere „' + book.title + '“ …')
      const zip = await archive(key, report, true)
      const title = book.title.replace(/[^a-zA-Z0-9ÄÖÜäöüß _-]/g, '-').slice(0, 40) || 'PDF'
      const name = 'Buch-' + title + '-' + dayOf(now) + '-' + uid().replaceAll('-', '') + '.zip'
      const entry: BackupEntry = {
        book: key,
        title: book.title,
        name,
        time: now.getTime(),
        bytes: zip.size,
        reason: reason === 'daily' && upgrading ? 'upgrade' : reason,
        digest: await hash(zip),
        revision,
        version,
      }
      report('ZIP schreiben und prüfen …')
      await target.write(zip, entry)
      log.unshift(entry)
      await setState(historyKey(id), JSON.stringify(log))
      written++
      const old = log.filter((e) => e.book === key).slice(backupLimit)
      for (const item of old) {
        if (!filePattern.test(item.name) || item.name === entry.name)
          throw Error('Unbekannter Archivname.')
        await target.retire(item)
        log = log.filter((e) => e !== item)
        await setState(historyKey(id), JSON.stringify(log))
      }
    } catch (e) {
      errors.push(
        '„' +
          book.title +
          '“ · ' +
          (e instanceof Error ? e.message : 'Ordner oder Speicherplatz prüfen.'),
      )
    }
  }
  if (errors.length) throw Error(errors.join('\n'))
  return written
}

let queue = Promise.resolve()
export function runBackups(reason: Reason, report: (s: string) => void, only?: string) {
  const job = async () => {
    const config = await folder()
    if (!config || (!config.enabled && (reason === 'daily' || reason === 'change'))) return 0
    try {
      const n = await saveCopies(config.id, await targetFor(config), reason, report, only)
      if (!only && n) await db.state.delete(warningKey)
      return n
    } catch (e) {
      const message =
        'Sicherung prüfen. ' + (e instanceof Error ? e.message : 'Ordner nicht erreichbar.')
      await setState(warningKey, message).catch(() => {})
      throw Error(message)
    }
  }
  const task = queue.then(() => (navigator.locks ? navigator.locks.request('buch-zip', job) : job()))
  queue = task.then(
    () => {},
    () => {},
  )
  return task
}
