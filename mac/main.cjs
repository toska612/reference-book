const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  net,
  protocol,
  ShareMenu,
  shell,
} = require('electron')
const { pathToFileURL } = require('node:url')
const fs = require('node:fs/promises')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const oauth = require('./oauth.cjs')
const origin = 'buch://app'
const files = new Map()
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'buch',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
])
// The existing profile holds IndexedDB, localStorage and drive-session.bin.
const { displayName, productName } = require('../package.json')
const profile =
  app.commandLine.getSwitchValue('user-data-dir') || path.join(app.getPath('appData'), productName)
require('node:fs').mkdirSync(profile, { recursive: true })
app.setPath('userData', profile)
app.setPath('sessionData', profile)
const backups = require('./backups.cjs')(profile)
app.setName(displayName)
app.whenReady().then(() => {
  app.setAboutPanelOptions({ applicationName: displayName, applicationVersion: app.getVersion() })
  const root = path.join(app.getAppPath(), 'dist')
  protocol.handle('buch', (request) => {
    const url = new URL(request.url),
      file = path.resolve(root, '.' + decodeURIComponent(url.pathname))
    if (url.hostname !== 'app' || !file.startsWith(root + path.sep))
      return new Response(null, { status: 403 })
    return net.fetch(pathToFileURL(file).href)
  })
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { role: 'appMenu' },
      {
        label: 'Bearbeiten',
        submenu: [
          { role: 'undo', registerAccelerator: false },
          { role: 'redo', registerAccelerator: false },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy', registerAccelerator: false },
          { role: 'paste', registerAccelerator: false },
          { role: 'selectAll' },
        ],
      },
      { role: 'windowMenu' },
    ]),
  )
  function create() {
    const w = new BrowserWindow({
      title: displayName,
      width: 1340,
      height: 875,
      minWidth: 650,
      minHeight: 520,
      backgroundColor: '#fff9f6',
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    })
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    w.webContents.on('will-navigate', (e) => e.preventDefault())
    w.loadURL(origin + '/index.html')
  }
  create()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) create()
  })
})
app.on('window-all-closed', () => app.quit())
ipcMain.handle('native', async (event, action, args) => {
  if (event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== origin + '/index.html')
    throw Error('Unbekannter Ursprung')
  const win = BrowserWindow.fromWebContents(event.sender)
  const { handle, data, url } = args,
    name = path.basename(args.name || 'Buch.pdf')
  if (action === 'token') return oauth.token(args)
  if (action === 'disconnect') return oauth.disconnect()
  if (action === 'chooseBackups') {
    const result = await dialog.showOpenDialog(win, {
      title: 'Privaten Sicherungsordner wählen',
      properties: ['openDirectory', 'createDirectory'],
    })
    return result.canceled ? '' : backups.choose(result.filePaths[0])
  }
  if (action === 'retireBackup') return backups.store(args)
  if (action === 'external' && /^https?:\/\//i.test(url)) return shell.openExternal(url)
  if (action === 'begin') {
    const key = randomUUID()
    const dir = await fs.mkdtemp(path.join(app.getPath('temp'), 'buch-'))
    const file = path.join(dir, name)
    if (file === dir || path.dirname(file) !== dir) throw Error('Ungültiger Dateiname.')
    files.set(key, file)
    return key
  }
  const file = files.get(handle)
  if (!file) throw Error('Unbekannte Datei')
  switch (action) {
    case 'backup':
      if (file === 'share') throw Error('Ungültige Sicherungsdatei.')
      return backups.store(args, file)
    case 'append':
      await fs.appendFile(file, Buffer.from(data, 'base64'), { mode: 0o600 })
      break
    case 'save': {
      const target = await dialog.showSaveDialog(win, { defaultPath: name })
      if (!target.canceled) await fs.copyFile(file, target.filePath)
      break
    }
    case 'share': {
      const menu = new ShareMenu({ filePaths: [file] })
      menu.popup({ window: win })
      files.set(handle, 'share')
      setTimeout(
        () => fs.rm(path.dirname(file), { recursive: true, force: true }).catch(() => {}),
        3600000,
      )
      break
    }
    case 'print': {
      const binary = app.isPackaged
        ? path.join(process.resourcesPath, 'BuchPrint')
        : path.join(app.getAppPath(), 'build', 'BuchPrint')
      await promisify(execFile)(binary, [file])
      break
    }
    case 'finish':
      files.delete(handle)
      if (file !== 'share') await fs.rm(path.dirname(file), { recursive: true, force: true })
      break
    default:
      throw Error('Unbekannte Aktion.')
  }
  return ''
})
