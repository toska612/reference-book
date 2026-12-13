import { call } from './native'
import { db, hash, integrate, transaction, setState, state, type Revision } from './db'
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
  // Download verified originals before making dependent records visible.
  for (const f of files) {
    const id = /^buch-([0-9a-f]{64})\.pdf$/.exec(f.name)?.[1]
    if (!id || (await db.files.get(id))) continue
    const blob = await remote.get(f)
    if ((await hash(blob)) !== id)
      throw Error('Unvollständige PDF von Google Drive. Erneuter Abruf erforderlich.')
    await db.files.put({ id, blob })
  }
  for (const f of files) {
    const id = /^stand-([0-9a-f]{64})\.json$/.exec(f.name)?.[1]
    if (!id || (await state('seen:' + id))) continue
    const b = await remote.get(f)
    if ((await hash(b)) !== id) throw Error('Unvollständige Notizdaten. Erneuter Abgleich erforderlich.')
    const list = revisions(JSON.parse(await b.text()))
    await transaction(async () => {
      for (const v of list) {
        if (v.book !== '*' && !(await db.files.get(v.book)))
          throw Error('Zugehöriges Buch noch nicht übertragen.')
        await integrate(v)
      }
      await setState('seen:' + id, '1')
    })
  }
  const ids = await db.files.toCollection().primaryKeys()
  for (const id of ids) {
    const name = fileName(id)
    if (!seen.has(name)) await remote.put(name, (await db.files.get(id))!.blob)
  }
  // Only acknowledge the exact snapshot sent, never changes made during a transfer.
  const pending = await db.pending.toArray()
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
