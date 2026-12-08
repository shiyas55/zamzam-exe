const { app, BrowserWindow, Menu, Tray, dialog, ipcMain, session, shell, nativeImage } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const readline = require('node:readline');

app.setName('Zamzam Foods');
const single = app.requestSingleInstanceLock();
if (!single) app.quit();
let window, tray, backend, quitting = false, stopped = false;
const token = crypto.randomBytes(48).toString('hex');
const root = path.resolve(__dirname, '..');
const dataDir = process.env.ZAMZAM_DATA_DIR || path.join(app.getPath('userData'), 'workspace');
const prefsPath = path.join(dataDir, 'ui-preferences.json');

function clampZoom(value) {
  const num = Math.round(Number(value));
  if (!Number.isFinite(num)) return 70;
  return Math.min(200, Math.max(50, num));
}

function readUiPrefs() {
  try {
    const raw = JSON.parse(fs.readFileSync(prefsPath, 'utf8'));
    return {
      zoomLevel: clampZoom(raw.zoomLevel ?? 70),
      fullscreen: raw.fullscreen !== false,
    };
  } catch {
    return { zoomLevel: 70, fullscreen: true };
  }
}

function writeUiPrefs(patch) {
  const next = { ...readUiPrefs(), ...patch };
  next.zoomLevel = clampZoom(next.zoomLevel);
  next.fullscreen = next.fullscreen !== false;
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(prefsPath, JSON.stringify(next, null, 2), { mode: 0o600 });
  return next;
}

function showWindow() {
  if (!window) return;
  const prefs = readUiPrefs();
  if (prefs.fullscreen && !window.isFullScreen()) window.setFullScreen(true);
  else if (!prefs.fullscreen && !window.isMaximized()) window.maximize();
  window.show();
  window.focus();
}
app.on('second-instance', showWindow);
app.on('activate', showWindow);

function startBackend() {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const logPath = path.join(dataDir, 'desktop.log');
  if (fs.existsSync(logPath) && fs.statSync(logPath).size > 5 * 1024 * 1024) fs.renameSync(logPath, `${logPath}.previous`);
  const log = fs.createWriteStream(logPath, { flags: 'a', mode: 0o600 });
  const embeddedPython = app.isPackaged && fs.existsSync(path.join(process.resourcesPath, 'backend', 'python.exe'));
  const binary = app.isPackaged ? path.join(process.resourcesPath, 'backend', embeddedPython ? 'python.exe' : 'zamzam-backend.exe')
    : process.env.ZAMZAM_PYTHON || path.join(root, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const args = app.isPackaged ? (embeddedPython ? [path.join(process.resourcesPath, 'backend', 'app', 'desktop_runtime.py')] : [])
    : [path.join(root, 'backend', 'desktop_runtime.py')];
  const pgBin = app.isPackaged ? path.join(process.resourcesPath, 'postgresql', 'bin')
    : process.env.ZAMZAM_PG_BIN || path.join(root, 'build', 'postgresql', 'pgsql', 'bin');
  const frontend = app.isPackaged ? path.join(process.resourcesPath, 'frontend') : path.join(root, 'frontend', 'dist');
  args.push('--data-dir', dataDir, '--pg-bin', pgBin, '--frontend-dir', frontend);
  return new Promise((resolve, reject) => {
    let ready = false;
    backend = spawn(binary, args, { env: { ...process.env, ZAMZAM_SESSION_TOKEN: token, PYTHONUNBUFFERED: '1' }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const timer = setTimeout(() => reject(new Error('Local database startup timed out. See desktop.log in the workspace folder.')), 180000);
    backend.stdout.pipe(log, { end: false }); backend.stderr.pipe(log, { end: false });
    readline.createInterface({ input: backend.stdout }).on('line', line => {
      try {
        const event = JSON.parse(line);
        if (event.event === 'ready' && /^http:\/\/127\.0\.0\.1:\d+$/.test(event.url)) {
          ready = true; clearTimeout(timer); resolve(event.url);
        }
      } catch { /* Backend diagnostics are written to the local log. */ }
    });
    backend.on('error', error => { clearTimeout(timer); reject(error); });
    backend.on('exit', () => {
      stopped = true; clearTimeout(timer); log.end();
      if (!ready) reject(new Error(`The local backend could not start. Log: ${logPath}`));
      else if (!quitting) { dialog.showErrorBox('Zamzam backend stopped', `Restart Zamzam to reopen your workspace. Log: ${logPath}`); app.quit(); }
    });
  });
}

if (single) app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  const origin = await startBackend();
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: [`${origin}/*`] }, (details, callback) => {
    details.requestHeaders['X-Zamzam-Desktop'] = token;
    callback({ requestHeaders: details.requestHeaders });
  });
  const prefs = readUiPrefs();
  ipcMain.on('zamzam:get-zoom-sync', event => { event.returnValue = readUiPrefs().zoomLevel; });
  ipcMain.on('zamzam:set-zoom-sync', (event, zoom) => {
    const updated = writeUiPrefs({ zoomLevel: zoom });
    if (window && !window.isDestroyed()) window.webContents.setZoomFactor(updated.zoomLevel / 100);
    event.returnValue = updated.zoomLevel;
  });
  ipcMain.on('zamzam:is-fullscreen-sync', event => {
    event.returnValue = Boolean(window && !window.isDestroyed() && window.isFullScreen());
  });
  ipcMain.on('zamzam:toggle-fullscreen-sync', event => {
    if (!window || window.isDestroyed()) { event.returnValue = false; return; }
    const nextFull = !window.isFullScreen();
    window.setFullScreen(nextFull);
    if (!nextFull) window.maximize();
    writeUiPrefs({ fullscreen: nextFull });
    event.returnValue = nextFull;
  });
  ipcMain.on('zamzam:set-fullscreen-sync', (event, value) => {
    const nextFull = Boolean(value);
    if (window && !window.isDestroyed()) {
      window.setFullScreen(nextFull);
      if (!nextFull) window.maximize();
    }
    writeUiPrefs({ fullscreen: nextFull });
    event.returnValue = nextFull;
  });
  ipcMain.on('zamzam:minimize-window', () => {
    if (window && !window.isDestroyed()) window.minimize();
  });
  ipcMain.on('zamzam:hide-window', () => {
    if (window && !window.isDestroyed()) window.hide();
  });
  ipcMain.on('zamzam:quit-app', () => { app.quit(); });

  window = new BrowserWindow({ title: 'Zamzam Foods', width: 1440, height: 920, minWidth: 960, minHeight: 680,
    fullscreen: prefs.fullscreen, autoHideMenuBar: true,
    icon: path.join(root, 'icon.ico'), backgroundColor: '#f1f5f3', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  window.webContents.on('did-finish-load', () => {
    window.webContents.setZoomFactor(readUiPrefs().zoomLevel / 100);
  });
  window.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') {
      event.preventDefault();
      const nextFull = !window.isFullScreen();
      window.setFullScreen(nextFull);
      if (!nextFull) window.maximize();
      writeUiPrefs({ fullscreen: nextFull });
    }
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`${origin}/`) && !url.startsWith(`blob:${origin}/`)) event.preventDefault();
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    // Existing invoice printing opens a blank child and writes its HTML there.
    if (url === 'about:blank') return { action: 'allow', overrideBrowserWindowOptions: {
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: undefined }
    } };
    if (/^https:\/\/(wa\.me|api\.whatsapp\.com|web\.whatsapp\.com)\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('did-create-window', child => {
    child.webContents.on('will-navigate', event => event.preventDefault());
    child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  });
  window.on('close', event => { if (!quitting) { event.preventDefault(); window.hide(); } });
  const trayIcon = process.platform === 'win32' ? path.join(root, 'icon.ico')
    : path.join(app.isPackaged ? process.resourcesPath : root, app.isPackaged ? 'frontend' : 'frontend/public', 'favicon.png');
  tray = new Tray(nativeImage.createFromPath(trayIcon).resize({ width: 20, height: 20 }));
  tray.setToolTip('Zamzam Foods — local database and hourly backup');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Zamzam Foods', click: showWindow },
    { label: 'Open workspace folder', click: () => shell.openPath(dataDir) },
    ...(process.platform === 'win32' ? [{ label: 'Start at Windows sign-in', type: 'checkbox',
      checked: app.getLoginItemSettings().openAtLogin, click: item => app.setLoginItemSettings({ openAtLogin: item.checked }) }] : []),
    { type: 'separator' }, { label: 'Quit Zamzam (pauses backups)', click: () => app.quit() }
  ]));
  tray.on('double-click', showWindow);
  await window.loadURL(origin);
  window.webContents.setZoomFactor(readUiPrefs().zoomLevel / 100);
  if (prefs.fullscreen) window.setFullScreen(true);
  else window.maximize();
  window.show();
}).catch(error => { console.error(error); dialog.showErrorBox('Cannot open Zamzam Foods', error.message); app.quit(); });

app.on('window-all-closed', () => { /* Tray owns the backend lifetime. */ });
app.on('before-quit', event => {
  quitting = true;
  if (backend && !stopped) {
    event.preventDefault();
    // EOF lets Python drain requests and stop PostgreSQL cleanly.
    backend.stdin.end();
    backend.once('exit', () => app.quit());
  }
});
