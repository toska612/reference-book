import { call } from './native'
import { editionFiles } from './pageOrder'
import { releaseUnused } from './books'
import { db, hash, merge, integrate, transaction, setState, state, type Revision } from './db'
import { revisions } from './archive'

type Resource = { name: string; id: string; size?: string }
export interface Remote {
  list(): Promise<Resource[]>
  get(file: Resource): Promise<Blob>
  put(name: string, blob: Blob): Promise<void>
}
const root = 'https://www.googleapis.com'
const endpoint = root + '/drive/v3'
const sessionKey = (name: string) => 'upload:' + name
export class Drive implements Remote {
  constructor(
    private token: string,
    private account: string,
    private signal: AbortSignal,
  ) {}
  async request(url: string, init: RequestInit = {}, ok: number[] = []) {
    if (new URL(url).origin !== root) throw Error('Unerwartetes Google-Ziel.')
    const headers = new Headers(init.headers)
    headers.set('Authorization', 'Bearer ' + this.token)
    const r = await fetch(url, {
      ...init,
      headers,
      signal: this.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    })
    if (r.ok || ok.includes(r.status)) return r
    const e = await r.json().catch(() => ({}))
    if (r.status === 507 || JSON.stringify(e).includes('storageQuotaExceeded'))
      throw Error('Google Drive ist voll. Änderungen bleiben lokal. Bitte Speicher freigeben.')
    if (r.status === 401 || r.status === 403)
      throw Error('Google Drive erneut autorisieren oder Kontingent prüfen.')
    throw Error(
      'Google Drive nicht erreichbar (HTTP ' + r.status + '). Lokale Änderungen bleiben erhalten.',
    )
  }
  async about() {
    const info = await (
      await this.request(
        endpoint + '/about?fields=user(permissionId,emailAddress),storageQuota(usage,limit)',
      )
    ).json()
    const id = info.user.permissionId
    if (!id) throw Error('Das Drive-Konto konnte nicht bestimmt werden.')
    if (this.account && this.account !== id)
      throw Error(
        'Anderes Google-Konto. Automatischer Abgleich wurde zum Schutz deiner Bücher gestoppt.',
      )
    this.account = id
    return {
      id,
      email: info.user.emailAddress,
      limit: Number(info.storageQuota?.limit),
      usage: Number(info.storageQuota?.usage),
    }
  }
  async list() {
    let next = '',
      out: Resource[] = []
    do {
      const args = new URLSearchParams({
        spaces: 'appDataFolder',
        q: "trashed = false and 'appDataFolder' in parents",
        fields: 'nextPageToken,files(id,name,size)',
        pageSize: '1000',
      })
      if (next) args.set('pageToken', next)
      const { files, nextPageToken } = await (await this.request(endpoint + '/files?' + args)).json()
      out = out.concat(files)
      next = nextPageToken
    } while (next)
    return out
  }
  async get(file: Resource) {
    const url = endpoint + '/files/' + encodeURIComponent(file.id) + '?alt=media'
    const size = Number(file.size),
      step = 4 * 1024 * 1024
    if (!(size > step)) return (await this.request(url)).blob()
    const id = this.account + ':' + file.id
    const chunks: Blob[] = []
    for (let start = 0; start < size; start += step) {
      const end = Math.min(start + step, size)
      const stored = await db.parts.get([id, start])
      if (stored?.data.size === end - start) {
        chunks.push(stored.data)
        continue
      }
      const response = await this.request(url, {
        headers: { Range: 'bytes=' + start + '-' + (end - 1) },
      })
      const data = await response.blob()
      if (response.status === 200 && data.size === size) {
        await db.parts.where('id').equals(id).delete()
        return data
      }
      if (response.status !== 206 || data.size !== end - start)
        throw Error('Download unvollständig. Der nächste Abgleich setzt ihn fort.')
      await db.parts.put({ id, start, data })
      chunks.push(data)
    }
    const blob = new Blob(chunks, {
      type: file.name.endsWith('.pdf') ? 'application/pdf' : 'application/json',
    })
    await db.parts.where('id').equals(id).delete()
    return blob
  }
  async put(name: string, blob: Blob) {
    const key = sessionKey(this.account + ':' + name)
    let url = await state(key),
      offset = 0
    if (url) {
      const r = await this.request(
        url,
        { method: 'PUT', headers: { 'Content-Range': 'bytes */' + blob.size }, body: new Blob() },
        [308, 404, 410],
      )
      if (r.ok) {
        await db.state.delete(key)
        return
      }
      if (r.status === 308) offset = accepted(r)
      else url = undefined
    }
    if (!url) {
      const r = await this.request(root + '/upload/drive/v3/files?uploadType=resumable', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Upload-Content-Type': blob.type,
          'X-Upload-Content-Length': String(blob.size),
        },
        body: JSON.stringify({ name, parents: ['appDataFolder'] }),
      })
      url = r.headers.get('Location') || ''
      if (!url || new URL(url).origin !== root) throw Error('Drive hat kein Upload-Ziel zurückgegeben.')
      await setState(key, url)
    }
    while (offset < blob.size) {
      const end = Math.min(blob.size, offset + 4 * 1024 * 1024)
      const r = await this.request(
        url,
        {
          method: 'PUT',
          headers: {
            'Content-Range': 'bytes ' + offset + '-' + (end - 1) + '/' + blob.size,
            'Content-Type': blob.type,
          },
          body: blob.slice(offset, end),
        },
        [308],
      )
      if (r.ok) {
        await db.state.delete(key)
        return
      }
      const next = accepted(r)
      if (next <= offset) throw Error('Upload nicht bestätigt. Nächster Abgleich setzt ihn fort.')
      offset = next
    }
    throw Error('Abschluss des Uploads ausstehend.')
  }
}
function accepted(r: Response) {
  const m = r.headers.get('Range')?.match(/bytes=0-(\d+)/)
  return m ? Number(m[1]) + 1 : 0
}
const fileName = (id: string) => 'buch-' + id + '.pdf'
export async function reconcile(remote: Remote) {
  const files = await remote.list(),
    seen = new Set(files.map((f) => f.name))
  // Read manifests before downloading: an old revision may refer to a superseded
  // 165 MB edition, or to a book which has since been deleted.
  const batches = new Map<string, Revision[]>()
  const changed = new Set<string>()
  for (const f of files) {
    const id = /^stand-([0-9a-f]{64})\.json$/.exec(f.name)?.[1]
    if (!id || batches.has(id) || (await state('seen:' + id))) continue
    const blob = await remote.get(f)
    if ((await hash(blob)) !== id)
      throw Error('Unvollständige Notizdaten. Erneuter Abgleich erforderlich.')
    const list = revisions(JSON.parse(await blob.text()))
    batches.set(id, list)
    for (const v of list) if (v.book !== '*') changed.add(v.book)
  }
  if (batches.size) {
    const heads = await db.heads.bulkGet([...changed])
    const books = new Map(heads.flatMap((h) => (h ? [[h.key, h.versions] as const] : [])))
    const obsolete: string[] = []
    for (const h of heads)
      for (const { value } of h?.versions ?? [])
        if (value?.kind === 'book') obsolete.push(...editionFiles(value))
    for (const list of batches.values())
      for (const v of list) if (v.key === v.book) books.set(v.book, merge(books.get(v.book) ?? [], v))
    const needed = new Set<string>()
    for (const id of changed) {
      const versions = books.get(id)
      if (!versions) throw Error('Zugehöriges Buch noch nicht übertragen.')
      for (const { value } of versions)
        if (value?.kind === 'book') {
          needed.add(id)
          for (const file of editionFiles(value)) needed.add(file)
        }
    }
    const downloads: { id: string; blob: Blob }[] = []
    for (const id of needed) {
      if (await db.files.get(id)) continue
      const file = files.find((f) => f.name === fileName(id))
      if (!file) throw Error('Zugehörige PDF noch nicht übertragen.')
      const blob = await remote.get(file)
      if ((await hash(blob)) !== id)
        throw Error('Unvollständige PDF von Google Drive. Erneuter Abruf erforderlich.')
      downloads.push({ id, blob })
    }
    await transaction(async () => {
      await db.files.bulkPut(downloads)
      for (const [id, list] of batches) {
        for (const v of list) await integrate(v)
        await setState('seen:' + id, '1')
      }
      for (const id of changed) {
        const h = await db.heads.get(id)
        if (h?.kind === 'deleted') {
          await db.views.delete(id)
          await db.pages.where('book').equals(id).delete()
          obsolete.push(id)
        } else if (h?.kind === 'book') {
          for (const { value } of h.versions)
            if (value?.kind === 'book')
              for (const file of [id, ...editionFiles(value)])
                if (!(await db.files.get(file))) throw Error('PDF während des Abgleichs geändert.')
        }
      }
      if (obsolete.length) await releaseUnused(obsolete)
    })
  }
  // Take both snapshots together: no new book revision can be uploaded without its actual PDF.
  const { pending, uploads } = await db.transaction('r', [db.files, db.pending], async () => {
    const ids = (await db.files.toCollection().primaryKeys()).filter((id) => !seen.has(fileName(id)))
    return { pending: await db.pending.toArray(), uploads: await db.files.bulkGet(ids) }
  })
  for (const item of uploads) if (item) await remote.put(fileName(item.id), item.blob)
  // Only acknowledge the exact snapshot sent, never changes made during a transfer.
  for (let n = 0; n < pending.length; n += 50) {
    const list = pending.slice(n, n + 50),
      blob = new Blob([JSON.stringify(list)], { type: 'application/json' })
    const id = await hash(blob),
      name = 'stand-' + id + '.json'
    if (!seen.has(name)) await remote.put(name, blob)
    await transaction(async () => {
      await setState('seen:' + id, '1')
      await db.pending.bulkDelete(list.map((v) => v.rev))
    })
  }
}
export async function authorize(signal: AbortSignal, client?: string, secret?: string) {
  const token = await call('token', {
    interactive: client !== undefined ? 'true' : 'false',
    client: client || '',
    secret: secret || '',
  })
  const drive = new Drive(token, (await state('account')) || '', signal)
  const info = await drive.about()
  await setState('account', info.id)
  return { drive, info }
}
