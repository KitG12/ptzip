const { contextBridge, ipcRenderer } = require('electron');
const arg = n => (process.argv.find(a => a.startsWith(`--${n}=`)) || '').split('=')[1] || '';
contextBridge.exposeInMainWorld('ptzipDesktop', {
  token: arg('ptzip-token'), version: arg('ptzip-version'), offline: arg('ptzip-offline') === '1',
  checkUpdates: () => ipcRenderer.invoke('ptzip:check-updates'),
  installUpdate: () => ipcRenderer.invoke('ptzip:install-update'),
  onUpdateProgress: callback => { const listener = (_event, fraction) => callback(fraction); ipcRenderer.on('ptzip:update-progress', listener); return () => ipcRenderer.removeListener('ptzip:update-progress', listener); },
  loadRigs: () => ipcRenderer.invoke('ptzip:rigs-load'),
  saveRigs: text => ipcRenderer.invoke('ptzip:rigs-save', text),
});
