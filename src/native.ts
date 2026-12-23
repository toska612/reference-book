export { displayName as APP } from '../package.json'
type Args = Record<string, string>
declare global {
  interface Window {
    mac?: { call: (action: string, args: Args) => Promise<string> }
    buch?: { postMessage: (s: string) => void; onmessage: (e: MessageEvent) => void }
  }
}
export const android = !!globalThis.window?.buch
export const tablet = android || (!globalThis.window?.mac && globalThis.navigator?.maxTouchPoints > 0)
const calls = new Map<string, { ok: (s: string) => void; fail: (e: Error) => void }>()
if (android && window.buch)
  window.buch.onmessage = (e) => {
    const { id, result, error } = JSON.parse(e.data)
    const c = calls.get(id)
    if (!c) return
    calls.delete(id)
    if (error) c.fail(new Error(error))
    else c.ok(result)
  }
export function call(action: string, args: Args = {}): Promise<string> {
  if (window.mac) return window.mac.call(action, args)
  if (window.buch)
    return new Promise((ok, fail) => {
      const id = crypto.randomUUID()
      calls.set(id, { ok, fail })
      window.buch!.postMessage(JSON.stringify({ action, id, ...args }))
    })
  return Promise.reject(Error('Diese Funktion benötigt die installierte Mac- oder Android-App.'))
}
export const dataURL = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
export async function output(file: Blob, name: string, action = 'save', options: Args = {}) {
  name = name.replace(/[\\/:?*"<>|\x00-\x1f]/g, '-')
  if (window.mac || window.buch) {
    const handle = await call('begin', { name, type: file.type })
    try {
      for (let i = 0; i < file.size; i += 384 * 1024)
        await call('append', {
          handle,
          data: (await dataURL(file.slice(i, i + 384 * 1024))).split(',')[1],
        })
      await call(action, { ...options, handle, name, type: file.type })
    } finally {
      await call('finish', { handle })
    }
    return
  }
  if (action === 'backup') throw Error('Sicherungsordner ist nicht verfügbar.')
  const url = URL.createObjectURL(file)
  if (action === 'print') {
    const w = window.open(url, '_blank')
    if (!w) throw Error('Bitte das PDF öffnen und im PDF-Dialog drucken.')
    w.onload = () => w.print()
  } else if (action === 'share') {
    const files = [new File([file], name, { type: file.type })]
    if (!navigator.canShare?.({ files }))
      throw Error('Systemfreigabe in der installierten App verfügbar.')
    await navigator.share({ files })
  } else {
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
  }
  setTimeout(() => URL.revokeObjectURL(url), 120000)
}
export function external(url: string) {
  if (!/^https?:\/\//i.test(url)) return
  if (window.mac || android) return call('external', { url })
  window.open(url, '_blank', 'noopener,noreferrer')
}
export async function readAloud(text: string, voice = '', lang = 'de-DE') {
  if (!text.trim()) throw Error('Noch kein Text verfügbar. Index und OCR prüfen.')
  if (android) return call('speak', { text, voice, lang })
  if (!window.speechSynthesis) throw Error('Keine Sprachsynthese verfügbar.')
  speechSynthesis.cancel()
  for (const s of text.match(/[\s\S]{1,900}(?:\s|$)|[\s\S]{1,900}/g) || []) {
    const u = new SpeechSynthesisUtterance(s)
    u.lang = lang
    u.voice = speechSynthesis.getVoices().find((v) => v.name === voice) || null
    speechSynthesis.speak(u)
  }
}
export function speech(action: 'pause' | 'resume' | 'cancel') {
  if (android) return call(action)
  window.speechSynthesis?.[action]()
}
export function png(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((ok, no) =>
    canvas.toBlob((b) => (b ? ok(b) : no(Error('Bildausgabe fehlgeschlagen.')))),
  )
}
export function bitmap(src: string) {
  const i = new Image()
  i.src = src
  return i.decode().then(() => i)
}
export async function picture(file: File) {
  if (!/^image\/(jpeg|png|gif|webp|bmp|avif)$/i.test(file.type))
    throw Error('Bitte PNG, JPEG, GIF, WebP, BMP oder AVIF wählen.')
  const im = await bitmap(await dataURL(file))
  const c = document.createElement('canvas'),
    s = Math.min(1, 2400 / Math.max(im.width, im.height))
  c.width = im.width * s
  c.height = im.height * s
  c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height)
  return { src: c.toDataURL(), ratio: im.width / im.height }
}
