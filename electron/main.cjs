// ptzIP desktop shell: opens its bundled copy of the app screens (the published site when there is none) and runs the discovery
// companion natively (UDP/multicast ONVIF, HTTP identification, TCP checks) with automatic pairing.
const { app, BrowserWindow, utilityProcess, shell, ipcMain, dialog } = require('electron');
const { checkRelease, downloadInstaller } = require('./updates.cjs');
const { startAppServer } = require('./app-server.cjs');
const { pairingToken } = require('./pairing.cjs');
const path = require('node:path');
const fs = require('node:fs');
const PUBLISHED_URL = 'https://ptzip.lovable.app';
// The bundled copy works with no internet. PTZIP_URL (development) and installers without a bundled copy use a web address.
let appUrl = process.env.PTZIP_URL || PUBLISHED_URL;
let offlineCopy = false;
const appOrigins = () => new Set([new URL(appUrl).origin, new URL(PUBLISHED_URL).origin]);
async function chooseApp() {
  if (process.env.PTZIP_URL) return;
  for (const port of [3343, 33431]) {
    try { appUrl = `${(await startAppServer(path.join(__dirname, '..', 'build', 'app'), port)).origin}/`; offlineCopy = true; return; } catch {}
  }
}
// Only the app's own main window may use these calls.
function ownWindow(event) {
  if (!appOrigins().has(new URL(event.senderFrame.url).origin) || event.senderFrame !== event.sender.mainFrame) throw Error('Not allowed.');
}
let token;
let helper;
let updateRequest;
let lastUpdate;
let installing;
ipcMain.handle('ptzip:check-updates', async event => {
  ownWindow(event);
  if (lastUpdate && Date.now() - lastUpdate.time < 60000) return lastUpdate.result;
  updateRequest ??= checkRelease(app.getVersion(), process.platform).then(result => {
    lastUpdate = { time: Date.now(), result }; return result;
  }).finally(() => { updateRequest = null; });
  return updateRequest;
});
// The user asks for this: the newer installer is saved to Downloads, checked, then opened for them to run. Nothing installs by itself.
ipcMain.handle('ptzip:install-update', async event => {
  ownWindow(event);
  if (!lastUpdate || !lastUpdate.result.available) throw Error('Check for updates first.');
  let sent = 0;
  installing ??= downloadInstaller(lastUpdate.result, app.getPath('downloads'), {
    onProgress: fraction => { if (Date.now() - sent > 200 || fraction === 1) { sent = Date.now(); if (!event.sender.isDestroyed()) event.sender.send('ptzip:update-progress', fraction); } },
  }).then(async saved => {
    const failed = await shell.openPath(saved.file);
    if (failed) shell.showItemInFolder(saved.file);
    return { file: path.basename(saved.file), verified: saved.verified, opened: !failed };
  }).finally(() => { installing = null; });
  return installing;
});
// Saved rigs live in a file beside the pairing token, so they survive updates and need no internet or account.
const rigFile = () => path.join(app.getPath('userData'), 'saved-rigs.json');
ipcMain.handle('ptzip:rigs-load', event => { ownWindow(event); try { return fs.readFileSync(rigFile(), 'utf8'); } catch { return ''; } });
ipcMain.handle('ptzip:rigs-save', (event, text) => {
  ownWindow(event);
  if (typeof text !== 'string' || text.length > 2 * 1024 * 1024) throw Error('Saved rigs are too large.');
  JSON.parse(text);
  fs.writeFileSync(rigFile(), text, { mode: 0o600 });
  return true;
});
// macOS: bundled sender that pins camera-search broadcasts to each adapter (see electron/native).
const bcast = path.join(process.resourcesPath || '', 'ptzip-bcast');
function startHelper() {
  token = pairingToken(path.join(app.getPath('userData'), 'rigrunner-pairing-token'));
  process.env.PTZIP_TOKEN = token;
  const bundled = path.join(__dirname, '..', 'build', 'ptzip-helper.cjs');
  const source = path.join(__dirname, '..', 'public', 'downloads', 'ptzip-helper.cjs');
  const origin = new URL(appUrl).origin;
  helper = utilityProcess.fork(fs.existsSync(bundled) ? bundled : source, [origin], {
    env: { ...process.env, PTZIP_TOKEN: token, ...(origin.startsWith('http://localhost') || origin.startsWith('http://127.0.0.1') ? { PTZIP_DEV_ORIGIN: '1' } : {}), ...(fs.existsSync(bcast) ? { PTZIP_BCAST: bcast } : {}) }, stdio: 'inherit',
  });
  // Exit code 48: the helper found its port taken, so some other helper is answering RigRunner and ptzIP.
  helper.on('exit', code => { if (code === 48) dialog.showErrorBox('ptzIP', 'Another program is already using ptzIP\'s local port (127.0.0.1:3344), so this app cannot answer scans or RigRunner.\n\nQuit any other ptzIP window and any helper running in Terminal, then reopen ptzIP.'); });
}
function createWindow() {
  const win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 900, minHeight: 600, title: 'ptzIP', backgroundColor: '#101317',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, additionalArguments: [`--ptzip-token=${token}`, `--ptzip-version=${app.getVersion()}`, `--ptzip-offline=${offlineCopy ? 1 : 0}`] },
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  // If the bundled copy cannot open, fall back to the published site once rather than showing a blank window.
  let fellBack = false;
  win.webContents.on('did-fail-load', (_event, code, _text, _url, mainFrame) => { if (mainFrame && offlineCopy && !fellBack && code !== -3) { fellBack = true; win.loadURL(PUBLISHED_URL); } });
  win.loadURL(appUrl);
}
app.whenReady().then(async () => { await chooseApp(); startHelper(); createWindow(); app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); }); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('quit', () => { try { helper?.kill(); } catch {} });
