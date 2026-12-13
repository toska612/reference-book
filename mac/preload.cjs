const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('mac', {
  call: (action, args) => ipcRenderer.invoke('native', action, args),
})
