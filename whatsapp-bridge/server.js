const express = require('express');
const cors = require('cors');
const qrcodeTerminal = require('qrcode-terminal');
const QRCode = require('qrcode');
const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
const path = require('path');
const fs = require('fs');

// Global handlers to prevent unhandled rejections from crashing the bridge
process.on('uncaughtException', (err) => {
  console.warn('⚠️ Process caught uncaughtException (handled):', err.message);
});
process.on('unhandledRejection', (reason) => {
  console.warn('⚠️ Process caught unhandledRejection (handled):', reason?.message || reason);
});

// Safe wrapper for LocalAuth on Windows to gracefully ignore EBUSY errors on logout
class SafeLocalAuth extends LocalAuth {
  async logout() {
    try {
      if (this.userDataDir) {
        await fs.promises
          .rm(this.userDataDir, {
            recursive: true,
            force: true,
            maxRetries: 3,
          })
          .catch((e) => {
            console.warn('LocalAuth logout note (session locked by process, skipped delete):', e.message);
          });
      }
    } catch (err) {
      console.warn('LocalAuth logout handled error:', err.message);
    }
  }
}

const AUTH_DIR = path.resolve(process.env.ZAMZAM_WA_AUTH_DIR || path.join(__dirname, '.wwebjs_auth'));

// Kill orphaned headless Chrome/Edge processes holding the WhatsApp auth session lock
function terminateOrphanedWwebjsBrowser() {
  if (process.platform !== 'win32') return;
  try {
    const { execFileSync } = require('child_process');
    const psScript = [
      `$selfPid = ${process.pid};`,
      `$parentPid = ${process.ppid || 0};`,
      `$targets = Get-CimInstance Win32_Process | Where-Object {`,
      `  $_.ProcessId -ne $selfPid -and`,
      `  $_.ProcessId -ne $parentPid -and`,
      `  ($_.Name -match 'chrome|msedge|headless') -and`,
      `  ($_.CommandLine -and ($_.CommandLine -match 'wwebjs_auth|whatsapp-auth|whatsapp-bridge' -or $_.CommandLine -match 'Zamzam Foods'))`,
      `};`,
      `foreach ($p in $targets) {`,
      `  try { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } catch {}`,
      `  try { & taskkill.exe /F /T /PID $p.ProcessId 2>$null } catch {}`,
      `}`,
    ].join(' ');
    execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      { timeout: 8000, stdio: 'ignore' }
    );
    console.log('🧹 Cleaned up any orphaned WhatsApp Chrome background processes.');
  } catch (e) {
    // Non-fatal if no process or command timeout
  }
}

// Delete stale lock files that Chromium leaves behind if PC powers off or process terminates abruptly
function cleanupStaleSessionLocks() {
  const authDir = AUTH_DIR;
  if (!fs.existsSync(authDir)) return;

  const lockFiles = new Set([
    'SingletonLock',
    'SingletonCookie',
    'SingletonSocket',
    'lockfile',
    'DevToolsActivePort',
    'LOCK',
  ]);

  function removeLocksInDir(dir, depth = 0) {
    if (depth > 6) return;
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          removeLocksInDir(full, depth + 1);
        } else if (lockFiles.has(entry.name)) {
          try {
            fs.unlinkSync(full);
            console.log(`🧹 Removed stale browser lock: ${full}`);
          } catch (e) {
            // Process may still be holding handle
          }
        }
      }
    } catch (e) {}
  }

  removeLocksInDir(authDir);
}

// Persistent marker for active WhatsApp profile folder inside AUTH_DIR (survives restarts/reboots cleanly)
const ACTIVE_SESSION_FILE = path.join(AUTH_DIR, 'active-session.txt');

function getActiveSessionClientId() {
  try {
    if (fs.existsSync(ACTIVE_SESSION_FILE)) {
      const saved = fs.readFileSync(ACTIVE_SESSION_FILE, 'utf8').trim();
      if (saved && /^[a-zA-Z0-9_-]+$/.test(saved) && saved !== 'session') {
        return saved;
      }
    }
  } catch {}
  return undefined;
}

function setActiveSessionClientId(clientId) {
  try {
    fs.mkdirSync(AUTH_DIR, { recursive: true });
    if (!clientId || clientId === 'session') {
      if (fs.existsSync(ACTIVE_SESSION_FILE)) fs.unlinkSync(ACTIVE_SESSION_FILE);
    } else {
      fs.writeFileSync(ACTIVE_SESSION_FILE, clientId, 'utf8');
    }
  } catch (err) {
    console.warn('Could not persist active-session marker:', err.message);
  }
}

function getActiveSessionDir() {
  const clientId = getActiveSessionClientId();
  return path.join(AUTH_DIR, clientId ? `session-${clientId}` : 'session');
}

// Sweep any leftover unused session folders when safe
function cleanupUnusedSessionDirs() {
  try {
    if (!fs.existsSync(AUTH_DIR)) return;
    const activeName = path.basename(getActiveSessionDir());
    const entries = fs.readdirSync(AUTH_DIR, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory() && entry.name.startsWith('session') && entry.name !== activeName) {
        try {
          fs.rmSync(path.join(AUTH_DIR, entry.name), { recursive: true, force: true, maxRetries: 2 });
        } catch {}
      }
    }
  } catch {}
}

// Migrate any legacy session_<timestamp> folder into the single persistent `session` folder
function consolidateLegacySessionDir() {
  try {
    if (!fs.existsSync(AUTH_DIR)) return;
    const canonicalDir = path.join(AUTH_DIR, 'session');
    if (fs.existsSync(canonicalDir) || fs.existsSync(ACTIVE_SESSION_FILE)) {
      cleanupUnusedSessionDirs();
      return;
    }
    const legacyDirs = fs
      .readdirSync(AUTH_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^session_\d+$/.test(d.name))
      .sort((a, b) => b.name.localeCompare(a.name));
    if (legacyDirs.length > 0) {
      const latest = path.join(AUTH_DIR, legacyDirs[0].name);
      fs.renameSync(latest, canonicalDir);
      console.log(`🔄 Consolidated legacy WhatsApp session ${legacyDirs[0].name} -> session`);
    }
    cleanupUnusedSessionDirs();
  } catch (err) {
    console.warn('Could not consolidate legacy WhatsApp session folder:', err.message);
  }
}

const app = express();
const PORT = process.env.PORT || process.env.WHATSAPP_PORT || 3005;

// Middleware
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

let client = null;
let clientReady = false;
let latestQrText = null;
let latestQrImage = null;
let latestPairingCode = null;
let pairingPhone = null;
let clientInfo = null;
let stepStatus = 'Initializing Chromium browser...';
let lastError = null;
let isResetting = false;
let isStartingClient = false;
let reconnectTimer = null;

// Incoming order queue (Holds overnight orders for local PC sync)
let incomingOrdersQueue = [];

// Fallback WhatsApp Web version if dynamic lookup fails
const FALLBACK_WA_VERSION = '2.3000.1051690951-alpha';
let currentWaVersion = FALLBACK_WA_VERSION;
let waVersionCachedAt = 0;

// Dynamically fetch current active WhatsApp Web version from WPPConnect repository (cached 6h)
async function resolveLatestWaVersion() {
  if (waVersionCachedAt && Date.now() - waVersionCachedAt < 6 * 3600 * 1000) {
    return currentWaVersion;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    const res = await fetch('https://raw.githubusercontent.com/wppconnect-team/wa-version/main/versions.json', {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json();
      if (data && data.currentVersion) {
        console.log(`[WhatsApp] Dynamically resolved latest Web Version: ${data.currentVersion}`);
        currentWaVersion = data.currentVersion;
        waVersionCachedAt = Date.now();
        return data.currentVersion;
      }
    }
  } catch (err) {
    console.warn(`[WhatsApp] Web version lookup note: ${err.message}. Using stable version: ${FALLBACK_WA_VERSION}`);
  }
  waVersionCachedAt = Date.now();
  currentWaVersion = FALLBACK_WA_VERSION;
  return FALLBACK_WA_VERSION;
}

function getBrowserExecutablePath() {
  if (process.env.PUPPETEER_EXECUTABLE_PATH) {
    return process.env.PUPPETEER_EXECUTABLE_PATH;
  }
  const localAppData = process.env.LOCALAPPDATA || '';
  const possiblePaths = [
    // Linux / Docker / Render
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    // macOS
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    // Windows (system and per-user installs)
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    ...(localAppData
      ? [
          path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
          path.join(localAppData, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        ]
      : []),
  ];

  for (const p of possiblePaths) {
    if (fs.existsSync(p)) {
      console.log(`Using system browser at: ${p}`);
      return p;
    }
  }
  return undefined;
}

// Determine Chrome path and Puppeteer flags
function getPuppeteerArgs() {
  const args = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--disable-accelerated-2d-canvas',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-session-crashed-bubble',
    '--disable-gpu',
    '--disable-extensions',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
  ];
  if (process.platform === 'linux') {
    args.push('--no-zygote');
  }
  const executablePath = getBrowserExecutablePath();
  const config = {
    headless: true,
    protocolTimeout: 240000,
    args,
  };
  if (executablePath) {
    config.executablePath = executablePath;
  }
  return config;
}

// Factory to create a WhatsApp Client instance with SafeLocalAuth
function createClient(version, customClientId) {
  const targetVersion = version || currentWaVersion || FALLBACK_WA_VERSION;
  console.log(`[WhatsApp] Initializing WhatsApp Web Client with version: ${targetVersion}`);

  const authOptions = {
    dataPath: AUTH_DIR,
  };
  if (customClientId) {
    authOptions.clientId = customClientId;
  }

  const clientConfig = {
    authStrategy: new SafeLocalAuth(authOptions),
    // Give slower Windows laptops / cold starts up to 2 minutes before timing out auth restore
    authTimeoutMs: 120000,
    qrMaxRetries: 15,
    // Load live web.whatsapp.com natively without CDP request interception, which can stall MMS media uploads.
    webVersionCache: {
      type: 'none',
    },
    puppeteer: {
      ...getPuppeteerArgs(),
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
    },
  };
  if (pairingPhone) {
    clientConfig.pairWithPhoneNumber = {
      phoneNumber: pairingPhone,
      showNotification: true,
    };
  }
  const newClient = new Client(clientConfig);

  attachClientListeners(newClient);
  return newClient;
}

// Attach all WhatsApp event listeners
function attachClientListeners(targetClient) {
  targetClient.on('loading_screen', (percent, message) => {
    stepStatus = `Loading WhatsApp Web: ${percent}% (${message || 'syncing'})`;
    console.log(`⏳ ${stepStatus}`);
  });

  targetClient.on('qr', async (qr) => {
    if (pairingPhone) return; // In pairing-code mode, avoid overwriting screen with QR
    latestQrText = qr;
    latestPairingCode = null;
    clientReady = false;
    clientInfo = null;
    stepStatus = 'QR Code Ready for Scanning';

    try {
      latestQrImage = await QRCode.toDataURL(qr);
    } catch (err) {
      console.error('Failed to generate QR data URL:', err);
    }

    console.log('\n======================================================');
    console.log('📱 SCAN THIS QR CODE IN WHATSAPP TO CONNECT:');
    console.log('(WhatsApp > Linked Devices > Link a Device)');
    console.log('Or open in your browser: http://localhost:' + PORT + '/qr');
    console.log('======================================================\n');
    qrcodeTerminal.generate(qr, { small: true });
  });

  targetClient.on('code', (code) => {
    latestPairingCode = code;
    latestQrText = null;
    latestQrImage = null;
    clientReady = false;
    clientInfo = null;
    stepStatus = '8-Digit Pairing Code Ready — Enter on Phone';
    console.log(`\n======================================================`);
    console.log(`🔑 WHATSAPP 8-DIGIT PAIRING CODE (${pairingPhone || 'phone'}): ${code}`);
    console.log(`======================================================\n`);
  });

  targetClient.on('ready', () => {
    clientReady = true;
    latestQrText = null;
    latestQrImage = null;
    latestPairingCode = null;
    pairingPhone = null;
    clientInfo = targetClient.info;
    stepStatus = 'Connected & Active';

    console.log('\n======================================================');
    console.log('✅ ZAMZAM FOODS WHATSAPP BRIDGE IS CONNECTED & READY!');
    console.log(`Connected Number: ${targetClient.info?.wid?.user || 'Active'}`);
    console.log(`Push Name: ${targetClient.info?.pushname || 'Zamzam'}`);
    console.log('======================================================\n');
  });

  targetClient.on('authenticated', () => {
    latestPairingCode = null;
    pairingPhone = null;
    stepStatus = 'Authenticated. Finalizing session...';
    console.log('🔐 WhatsApp Session authenticated successfully.');
  });

  targetClient.on('auth_failure', (msg) => {
    lastError = `Authentication failure: ${msg}`;
    stepStatus = 'Auth Failed';
    console.error('❌ WhatsApp Authentication failure:', msg);
    clientReady = false;
  });

  targetClient.on('disconnected', async (reason) => {
    stepStatus = `Disconnected: ${reason}`;
    console.warn('⚠️ WhatsApp client disconnected:', reason);
    clientReady = false;
    latestQrText = null;
    latestQrImage = null;
    clientInfo = null;

    if (shuttingDown || isResetting) return;

    if (reason === 'LOGOUT') {
      console.log('🔄 WhatsApp unlinked from phone (LOGOUT). Generating fresh QR...');
      setTimeout(async () => {
        try {
          await resetWhatsAppSession();
        } catch (e) {
          console.error('Error during auto-reset after logout:', e.message);
        }
      }, 3000);
      return;
    }

    // Transient disconnect (Wi-Fi drop, PC sleep/wake, browser crash):
    // Always preserve the saved `session` folder and reconnect without asking for a new QR scan.
    console.log('🔄 Transient disconnect. Reconnecting with saved session in 5s...');
    scheduleReconnect(5000);
  });

  // Incoming message listener (Receives 24/7 orders and queues for local PC)
  targetClient.on('message', async (msg) => {
    try {
      const sender = msg.from; // e.g. 919847012345@c.us
      const text = msg.body || '';
      console.log(`📩 Incoming WhatsApp from ${sender}: ${text}`);

      const cleanPhone = sender.replace(/\D/g, '');
      const orderData = {
        id: Date.now().toString(),
        sender,
        phone: cleanPhone,
        message: text,
        timestamp: new Date().toISOString(),
        receivedAt: new Date().toLocaleTimeString('en-IN'),
      };

      // Store in memory queue for local PC pickup
      incomingOrdersQueue.unshift(orderData);
      if (incomingOrdersQueue.length > 500) incomingOrdersQueue.pop();

      // Auto-reply if message looks like an order template
      const lower = text.toLowerCase();
      if (lower.includes('order') || lower.includes('porotta') || lower.includes('chapathi') || text.includes('1.')) {
        await msg.reply('✅ *Zamzam Foods Order Received!*\nThank you. Your daily order is recorded and is being prepared for dispatch.');
      }
    } catch (err) {
      console.error('Error in message listener:', err);
    }
  });
}

function scheduleReconnect(delayMs = 10000) {
  if (shuttingDown || isResetting) return;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (!clientReady && !shuttingDown && !isResetting) {
      void startClientSession();
    }
  }, delayMs);
}

// Ensure active session dir is unlocked before Chromium starts
async function ensureSessionUnlocked() {
  const sessionDir = getActiveSessionDir();
  const lockCandidates = ['lockfile', 'SingletonLock', 'SingletonCookie', 'SingletonSocket', 'DevToolsActivePort'];
  for (let i = 0; i < 3; i++) {
    cleanupStaleSessionLocks();
    const stillLocked = lockCandidates.some((name) => fs.existsSync(path.join(sessionDir, name)));
    if (!stillLocked) return;
    terminateOrphanedWwebjsBrowser();
    await new Promise((r) => setTimeout(r, 1000));
  }
  cleanupStaleSessionLocks();
}

// Function to start client session always reusing the active persistent session directory
async function startClientSession() {
  if (isStartingClient || shuttingDown) return;
  isStartingClient = true;
  try {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }

    consolidateLegacySessionDir();
    await ensureSessionUnlocked();
    const targetVer = await resolveLatestWaVersion();
    const activeClientId = getActiveSessionClientId();

    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (isResetting || shuttingDown) return;
      if (client) {
        await Promise.race([client.destroy().catch(() => {}), new Promise((r) => setTimeout(r, 2500))]);
        client = null;
      }

      lastError = null;
      client = createClient(targetVer, activeClientId);
      stepStatus =
        attempt === 1
          ? 'Starting Chromium browser & restoring WhatsApp session...'
          : `Clearing stale browser lock (attempt ${attempt}/${maxAttempts})...`;

      try {
        await client.initialize();
        lastError = null;
        return;
      } catch (err) {
        const errMsg = err?.message || String(err);
        console.error(`❌ Error initializing WhatsApp client (attempt ${attempt}/${maxAttempts}):`, errMsg);

        const isLockErr =
          errMsg.includes('The browser is already running') ||
          errMsg.includes('userDataDir') ||
          errMsg.includes('EBUSY') ||
          errMsg.includes('Singleton');

        if (isLockErr && attempt < maxAttempts) {
          console.log('🔄 Browser lock detected after restart/shutdown. Cleaning zombie processes and retrying saved session...');
          stepStatus = 'Clearing browser lock from previous shutdown and restoring session...';
          terminateOrphanedWwebjsBrowser();
          await new Promise((r) => setTimeout(r, 1800));
          cleanupStaleSessionLocks();
          continue;
        }

        lastError = errMsg;
        stepStatus = 'Waiting for connection to restore saved WhatsApp session...';
        scheduleReconnect(10000);
        return;
      }
    }
  } finally {
    isStartingClient = false;
  }
}

// Reconnect using existing saved WhatsApp session without logging out
async function reconnectWhatsAppSession() {
  if (isResetting || shuttingDown) return;
  console.log('🔄 Reconnecting WhatsApp session using saved profile...');
  stepStatus = 'Reconnecting saved WhatsApp session...';
  lastError = null;
  clientReady = false;
  clientInfo = null;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (client) {
    await Promise.race([client.destroy().catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
    client = null;
  }
  terminateOrphanedWwebjsBrowser();
  await new Promise((r) => setTimeout(r, 800));
  cleanupStaleSessionLocks();
  isStartingClient = false;
  await startClientSession();
}

// Function to cleanly reset WhatsApp session (destroys client, removes/rotates session, creates fresh QR)
async function resetWhatsAppSession() {
  if (isResetting) return;
  isResetting = true;

  try {
    console.log('🔄 Performing complete WhatsApp session reset...');
    stepStatus = 'Resetting WhatsApp session & preparing new QR...';
    lastError = null;
    clientReady = false;
    latestQrText = null;
    latestQrImage = null;
    latestPairingCode = null;
    pairingPhone = null;
    clientInfo = null;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }

    if (client) {
      await Promise.race([
        client.destroy().then(() => console.log('✅ Previous client destroyed.')).catch((err) => {
          console.warn('Warning during client destroy:', err.message);
        }),
        new Promise((r) => setTimeout(r, 3000)),
      ]);
      client = null;
    }

    // Force-kill any orphaned headless Chrome/Edge processes locking AUTH_DIR
    terminateOrphanedWwebjsBrowser();
    await new Promise((r) => setTimeout(r, 1000));
    cleanupStaleSessionLocks();

    // Try removing all existing session folders cleanly; if Windows still holds EBUSY on old folder,
    // switch active-session marker to a fresh folder name so QR generation never gets blocked.
    let deletedCleanly = true;
    if (fs.existsSync(AUTH_DIR)) {
      const entries = fs.readdirSync(AUTH_DIR, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory() && entry.name.startsWith('session')) {
          const targetDir = path.join(AUTH_DIR, entry.name);
          try {
            fs.rmSync(targetDir, { recursive: true, force: true, maxRetries: 3 });
          } catch (rmErr) {
            deletedCleanly = false;
            console.warn(`Note: ${entry.name} still locked by Windows, rotating to a clean profile.`);
          }
          if (fs.existsSync(targetDir)) deletedCleanly = false;
        }
      }
    }

    if (deletedCleanly) {
      setActiveSessionClientId(undefined);
    } else {
      setActiveSessionClientId(`s${Date.now()}`);
    }
  } finally {
    isResetting = false;
  }

  isStartingClient = false;
  await startClientSession();
}

// Helper: Format phone number into WhatsApp chatId
function formatChatId(phone) {
  if (!phone) return null;
  let digits = String(phone).replace(/\D/g, '');
  if (digits.length === 10) {
    digits = `91${digits}`; // Default to India 91 for 10-digit numbers
  }
  return `${digits}@c.us`;
}

// Normalize international phone digits for WhatsApp pairing code
function normalizePairingPhone(raw) {
  let digits = String(raw || '').replace(/\D/g, '').replace(/^0+/, '');
  if (digits.length === 10) digits = `91${digits}`;
  return digits.length >= 11 ? digits : null;
}

// API Routes

// QR and Dashboard Web Page renderer
function renderQrPage(req, res) {
  if (req.headers.accept && req.headers.accept.includes('application/json')) {
    return res.status(200).json({
      status: 'ok',
      connected: clientReady,
      hasQr: Boolean(latestQrImage),
      pairingCode: latestPairingCode,
      pairingPhone,
      stepStatus,
    });
  }

  if (clientReady) {
    return res.status(200).send(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Zamzam WhatsApp Bridge</title>
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <style>
            body { font-family: system-ui, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: #0f172a; color: #fff; text-align: center; padding: 20px; }
            .box { background: #1e293b; padding: 2.5rem; border-radius: 16px; border: 1px solid #334155; max-width: 460px; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.5); }
            h2 { color: #22c55e; margin-top: 0; }
            .btn-reset { display: inline-block; margin-top: 15px; padding: 8px 16px; background: #334155; color: #94a3b8; text-decoration: none; border-radius: 8px; font-size: 0.85rem; border: 1px solid #475569; }
            .btn-reset:hover { background: #475569; color: #fff; }
          </style>
        </head>
        <body>
          <div class="box">
            <h2>✅ WhatsApp Connected</h2>
            <p>Your WhatsApp session is active and ready to send bills automatically.</p>
            <p><strong>Connected Number:</strong> ${client?.info?.wid?.user || 'Active'}</p>
            <p><strong>Push Name:</strong> ${client?.info?.pushname || 'Zamzam'}</p>
            <hr style="border: 0; border-top: 1px solid #334155; margin: 1.5rem 0;" />
            <div style="display: flex; gap: 10px; justify-content: center; flex-wrap: wrap;">
              <a href="/reconnect" class="btn-reset" style="background: #1d4ed8; color: #fff; border-color: #3b82f6;">🔄 Reconnect Session</a>
              <a href="/reset" class="btn-reset" style="background: #dc2626; color: #fff; border-color: #ef4444;" onclick="return confirm('Remove current WhatsApp link and scan a new QR code?');">🗑️ Remove &amp; Connect New</a>
            </div>
          </div>
        </body>
      </html>
    `);
  }

  if (latestPairingCode) {
    const formattedCode = latestPairingCode.length === 8
      ? `${latestPairingCode.slice(0, 4)}-${latestPairingCode.slice(4)}`
      : latestPairingCode;
    return res.status(200).send(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Zamzam WhatsApp Bridge - Pairing Code</title>
          <meta http-equiv="refresh" content="6">
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <style>
            body { font-family: system-ui, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: #0f172a; color: #fff; text-align: center; padding: 20px 10px; }
            .box { background: #1e293b; padding: 2rem; border-radius: 16px; border: 1px solid #334155; max-width: 440px; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.5); }
            .code-box { font-family: monospace; font-size: 2.2rem; font-weight: 800; letter-spacing: 0.18em; background: #fff; color: #b91c1c; padding: 14px 20px; border-radius: 12px; margin: 1rem 0; border: 3px solid #dc2626; user-select: all; }
            p { color: #94a3b8; font-size: 0.9rem; line-height: 1.4; }
            ol { text-align: left; font-size: 0.85rem; color: #cbd5e1; padding-left: 1.2rem; }
            .btn-reset { display: inline-block; margin-top: 10px; padding: 8px 14px; background: #ef4444; color: #fff; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 0.82rem; border: none; cursor: pointer; }
          </style>
        </head>
        <body>
          <div class="box">
            <h2 style="margin: 0 0 0.4rem 0;">🔑 Link with Phone Number</h2>
            <p>Pairing code for <b>+${pairingPhone || ''}</b> (no camera needed):</p>
            <div class="code-box">${formattedCode}</div>
            <ol>
              <li>Open <b>WhatsApp</b> on your phone</li>
              <li>Tap <b>Linked Devices → Link a Device</b></li>
              <li>Tap <b>"Link with phone number instead"</b> at the bottom</li>
              <li>Type the 8-character code above</li>
            </ol>
            <div style="margin-top: 16px; display: flex; gap: 10px; justify-content: center; flex-wrap: wrap;">
              <a href="/cancel-pair-code" class="btn-reset" style="background: #2563eb;">📷 Use QR Code Instead</a>
              <a href="/reset" class="btn-reset" onclick="return confirm('Reset session and start fresh?');">🗑️ Remove &amp; Reset</a>
            </div>
          </div>
        </body>
      </html>
    `);
  }

  if (!latestQrImage) {
    return res.status(200).send(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Zamzam WhatsApp Bridge</title>
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <style>
            body { font-family: system-ui, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: #0f172a; color: #fff; text-align: center; padding: 20px; }
            .box { background: #1e293b; padding: 2.2rem; border-radius: 16px; border: 1px solid #334155; max-width: 440px; }
            .status-badge { display: inline-block; padding: 6px 14px; background: #334155; border-radius: 999px; font-size: 0.85rem; color: #38bdf8; margin: 10px 0; font-family: monospace; }
            .spinner { width: 36px; height: 36px; border: 3px solid #334155; border-top-color: #38bdf8; border-radius: 50%; animation: spin 1s linear infinite; margin: 0 auto 1rem; }
            @keyframes spin { to { transform: rotate(360deg); } }
            .btn-reset { display: inline-block; margin-top: 12px; padding: 8px 14px; background: #dc2626; color: #fff; text-decoration: none; border-radius: 8px; font-size: 0.82rem; font-weight: 600; border: none; cursor: pointer; }
            .pair-card { margin-top: 16px; padding: 12px; background: #0f172a; border-radius: 10px; border: 1px solid #334155; text-align: left; }
            .pair-row { display: flex; gap: 6px; margin-top: 8px; }
            input[type="text"] { flex: 1; padding: 8px 10px; border-radius: 6px; border: 1px solid #475569; background: #1e293b; color: #fff; font-size: 0.85rem; }
          </style>
        </head>
        <body>
          <div class="box">
            <div class="spinner"></div>
            <h2 style="margin: 0;">⏳ Connecting WhatsApp...</h2>
            <div id="step-status" class="status-badge">${stepStatus}</div>
            <p style="color: #94a3b8; font-size: 0.9rem;">Starting Chromium browser &amp; preparing WhatsApp Web.<br/>Screen updates automatically as soon as QR / Code is ready.</p>
            <div id="err-box">${lastError ? `<p style="color: #f87171; font-size: 0.8rem; background: #450a0a; padding: 8px; border-radius: 8px;">⚠️ ${lastError}</p>` : ''}</div>
            <form class="pair-card" action="/pair-code" method="GET">
              <div style="font-size: 0.8rem; font-weight: 700; color: #e2e8f0;">🔑 No Camera? Link with 8-Digit Code:</div>
              <div class="pair-row">
                <input type="text" name="phone" value="${pairingPhone || ''}" placeholder="WhatsApp Number (e.g. 9847012345)" required />
                <button type="submit" class="btn-reset" style="margin-top: 0; background: #dc2626;">Get Code</button>
              </div>
            </form>
            <div style="margin-top: 16px; display: flex; gap: 10px; justify-content: center; flex-wrap: wrap;">
              <a href="/reconnect" class="btn-reset" style="background: #2563eb;">🔄 Reconnect Saved</a>
              <a href="/reset" class="btn-reset" onclick="return confirm('Remove current session and get a fresh QR code?');">🗑️ Remove &amp; Connect New</a>
            </div>
          </div>
          <script>
            setInterval(async function() {
              try {
                const r = await fetch('/status');
                if (!r.ok) return;
                const s = await r.json();
                if (s.connected || s.hasQr || s.pairingCode) {
                  window.location.href = '/qr';
                  return;
                }
                const el = document.getElementById('step-status');
                if (el && s.stepStatus) el.textContent = s.stepStatus;
                const eb = document.getElementById('err-box');
                if (eb) {
                  eb.innerHTML = s.lastError
                    ? '<p style="color:#f87171;font-size:0.8rem;background:#450a0a;padding:8px;border-radius:8px;">⚠️ ' + s.lastError.replace(/</g, '&lt;') + '</p>'
                    : '';
                }
              } catch {}
            }, 1500);
          </script>
        </body>
      </html>
    `);
  }

  res.status(200).send(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>Zamzam WhatsApp Bridge - Scan QR</title>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>
          body { font-family: system-ui, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: #0f172a; color: #fff; text-align: center; padding: 20px 10px; }
          .box { background: #1e293b; padding: 2rem; border-radius: 16px; border: 1px solid #334155; max-width: 440px; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.5); }
          img { background: #fff; padding: 12px; border-radius: 12px; margin: 1rem 0; width: 260px; height: 260px; }
          p { color: #94a3b8; font-size: 0.9rem; line-height: 1.4; }
          ol { text-align: left; font-size: 0.85rem; color: #cbd5e1; padding-left: 1.2rem; }
          .trouble-box { margin-top: 1.2rem; padding: 12px; background: #0f172a; border-radius: 8px; border: 1px solid #334155; font-size: 0.82rem; color: #94a3b8; text-align: left; }
          .btn-reset { display: inline-block; margin-top: 10px; padding: 8px 16px; background: #ef4444; color: #fff; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 0.82rem; }
          .btn-reset:hover { background: #dc2626; }
        </style>
        <script>
          setInterval(async function() {
            try {
              const r = await fetch('/status');
              if (!r.ok) return;
              const s = await r.json();
              if (s.connected || s.pairingCode || !s.hasQr) {
                window.location.href = '/qr';
              }
            } catch {}
          }, 2500);
        </script>
      </head>
      <body>
        <div class="box">
          <h2 style="margin: 0 0 0.5rem 0;">📱 Link WhatsApp</h2>
          <p>Scan this QR code using WhatsApp on your primary phone:</p>
          <img src="${latestQrImage}" alt="WhatsApp QR Code" />
          <ol>
            <li>Open WhatsApp on your phone</li>
            <li>Tap <b>Linked Devices</b> (or 3 dots &gt; Linked Devices)</li>
            <li>Tap <b>Link a Device</b> and point camera here</li>
          </ol>
          <div class="trouble-box">
            <strong style="color: #e2e8f0;">🔑 Link Without Camera (8-Digit Phone Code):</strong>
            <form action="/pair-code" method="GET" style="display: flex; gap: 6px; margin-top: 8px;">
              <input type="text" name="phone" placeholder="WhatsApp Number (e.g. 9847012345)" required style="flex: 1; padding: 7px 10px; border-radius: 6px; border: 1px solid #475569; background: #1e293b; color: #fff; font-size: 0.82rem;" />
              <button type="submit" class="btn-reset" style="margin-top: 0; border: none; cursor: pointer;">Get Code</button>
            </form>
          </div>
          <div class="trouble-box">
            <strong style="color: #fbbf24;">⚠️ Phone says "Can't link new devices right now"?</strong>
            <ul style="padding-left: 1.2rem; margin: 6px 0;">
              <li>Check <b>Linked Devices</b> on your phone: if 4 devices are already linked, or old sessions exist, tap them and <b>Log Out</b>.</li>
              <li>Make sure WhatsApp on your phone is updated in Play Store / App Store.</li>
              <li>If you tried scanning many times quickly, WhatsApp may enforce a 10-15 minute security cooldown.</li>
            </ul>
            <div style="text-align: center;">
              <a href="/reset" class="btn-reset" onclick="return confirm('Clear session cache and regenerate a brand-new QR code?');">🔄 Reset Session & Get New QR</a>
            </div>
          </div>
        </div>
      </body>
    </html>
  `);
}

// 0. Root & QR routes
app.get('/', renderQrPage);
app.get('/qr', renderQrPage);

// 0b. Session reconnect & reset routes (respond immediately while browser restarts in background)
app.get('/reconnect', (req, res) => {
  void reconnectWhatsAppSession();
  res.redirect('/qr');
});

app.post('/reconnect', (req, res) => {
  void reconnectWhatsAppSession();
  res.json({ success: true, message: 'WhatsApp reconnect initiated.' });
});

app.post('/api/reconnect', (req, res) => {
  void reconnectWhatsAppSession();
  res.json({ success: true, message: 'WhatsApp reconnect initiated.' });
});

app.get('/reset', (req, res) => {
  void resetWhatsAppSession();
  res.redirect('/qr');
});

app.post('/reset', (req, res) => {
  void resetWhatsAppSession();
  res.json({ success: true, message: 'WhatsApp session reset initiated.' });
});

app.get('/pair-code', async (req, res) => {
  const normalized = normalizePairingPhone(req.query.phone);
  if (!normalized) {
    return res.redirect('/qr');
  }
  pairingPhone = normalized;
  latestPairingCode = null;
  if (clientReady) return res.redirect('/qr');
  if (client && client.pupPage && latestQrText) {
    try {
      const code = await withPromiseTimeout(client.requestPairingCode(normalized, true), 20000, 'Pairing code request');
      latestPairingCode = code;
      stepStatus = '8-Digit Pairing Code Ready — Enter on Phone';
      return res.redirect('/qr');
    } catch (err) {
      console.warn('Direct requestPairingCode fallback to reconnect:', err.message);
    }
  }
  void reconnectWhatsAppSession();
  res.redirect('/qr');
});

app.get('/cancel-pair-code', (req, res) => {
  pairingPhone = null;
  latestPairingCode = null;
  if (client && client.pupPage) {
    void client.cancelPairingCode().catch(() => {});
  }
  res.redirect('/qr');
});

app.post('/api/pair-code', async (req, res) => {
  try {
    if (clientReady) {
      return res.json({ success: true, alreadyConnected: true });
    }
    const normalized = normalizePairingPhone(req.body?.phone);
    if (!normalized) {
      return res.status(400).json({ success: false, error: 'Enter a valid 10-digit or international WhatsApp number.' });
    }
    pairingPhone = normalized;
    latestPairingCode = null;
    if (client && client.pupPage && latestQrText) {
      try {
        const code = await withPromiseTimeout(client.requestPairingCode(normalized, true), 20000, 'Pairing code request');
        latestPairingCode = code;
        stepStatus = '8-Digit Pairing Code Ready — Enter on Phone';
        return res.json({
          success: true,
          code,
          formattedCode: code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code,
          phone: normalized,
        });
      } catch (err) {
        console.warn('Direct /api/pair-code fallback to reconnect:', err.message);
      }
    }
    void reconnectWhatsAppSession();
    return res.json({ success: true, pending: true, phone: normalized });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/cancel-pair-code', (req, res) => {
  pairingPhone = null;
  latestPairingCode = null;
  if (client && client.pupPage) {
    void client.cancelPairingCode().catch(() => {});
  }
  res.json({ success: true });
});

app.post('/api/reset', (req, res) => {
  void resetWhatsAppSession();
  res.json({ success: true, message: 'WhatsApp session reset initiated.' });
});

// 0c. UptimeRobot Health Check (Keeps Render service awake 24/7)
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    connected: clientReady,
    uptimeSeconds: Math.floor(process.uptime()),
    pendingOrdersCount: incomingOrdersQueue.length,
    timestamp: new Date().toISOString(),
  });
});

// 1. Status Check
app.get('/status', (req, res) => {
  res.json({
    connected: clientReady,
    hasQr: Boolean(latestQrImage),
    pairingCode: latestPairingCode,
    pairingPhone,
    stepStatus,
    lastError,
    pendingOrdersCount: incomingOrdersQueue.length,
    waVersion: currentWaVersion,
    info: clientInfo
      ? {
          phone: clientInfo.wid?.user,
          name: clientInfo.pushname,
        }
      : null,
  });
});

// 1b. Order Queue Sync for Local PC
app.get('/api/orders/pending', (req, res) => {
  res.json({
    count: incomingOrdersQueue.length,
    orders: incomingOrdersQueue,
  });
});

app.post('/api/orders/clear', (req, res) => {
  const count = incomingOrdersQueue.length;
  incomingOrdersQueue = [];
  res.json({ success: true, cleared: count });
});

function withPromiseTimeout(promise, ms, label) {
  let timer;
  return new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`${label} timed out after ${Math.round(ms / 1000)}s`);
      err.statusCode = 504;
      reject(err);
    }, ms);
    promise.then(
      (val) => { clearTimeout(timer); resolve(val); },
      (err) => { clearTimeout(timer); reject(err); }
    );
  });
}

function extractSerializedId(idObj) {
  if (!idObj) return null;
  if (typeof idObj === 'string') return idObj;
  return idObj._serialized || idObj.$1 || idObj.id || null;
}

async function resolveWhatsAppChatId(phone) {
  const fallbackChatId = formatChatId(phone);
  if (!fallbackChatId) return null;
  const digits = fallbackChatId.replace(/@c\.us$/, '');
  const startedAt = Date.now();
  try {
    const numberId = await withPromiseTimeout(client.getNumberId(digits), 10000, 'WhatsApp number lookup');
    const serialized = extractSerializedId(numberId);
    if (serialized) {
      console.log(`🔎 Resolved ${digits} -> ${serialized} in ${Date.now() - startedAt}ms`);
      return serialized;
    }
    const err = new Error(`Phone number ${digits} is not registered on WhatsApp.`);
    err.statusCode = 400;
    throw err;
  } catch (err) {
    if (err && err.statusCode === 400) throw err;
    console.warn(`⚠️ getNumberId fallback (${Date.now() - startedAt}ms):`, err.message);
    return fallbackChatId;
  }
}

let isRecoveringClient = false;
function handleSendError(res, label, error) {
  console.error(`❌ Error ${label}:`, error);
  const errMsg = error?.message || String(error);
  if (
    !isRecoveringClient &&
    (errMsg.includes('detached Frame') ||
      errMsg.includes('Session closed') ||
      errMsg.includes('Execution context was destroyed') ||
      errMsg.includes('Target closed'))
  ) {
    isRecoveringClient = true;
    console.warn('🔄 Detached frame or stale browser detected. Restarting browser session...');
    clientReady = false;
    const oldClient = client;
    client = null;
    Promise.resolve()
      .then(() => oldClient?.destroy?.().catch(() => {}))
      .then(() => {
        terminateOrphanedWwebjsBrowser();
        return startClientSession();
      })
      .catch((e) => console.error('Auto-reinit error:', e))
      .finally(() => {
        isRecoveringClient = false;
      });
  }
  return res.status(error?.statusCode || 500).json({
    success: false,
    error: errMsg || 'Failed to send WhatsApp message.',
  });
}

// 3. Send File (PDF or Image)
app.post('/send-file', async (req, res) => {
  try {
    const { phone, base64, filename, mimetype, caption } = req.body;

    if (!clientReady || !client) {
      return res.status(503).json({
        success: false,
        error: 'WhatsApp Bridge is not connected yet. Please scan the QR code at /qr first.',
      });
    }

    if (!phone) {
      return res.status(400).json({ success: false, error: 'Phone number is required.' });
    }

    if (!base64) {
      return res.status(400).json({ success: false, error: 'File base64 data is required.' });
    }

    const chatId = await resolveWhatsAppChatId(phone);
    if (!chatId) {
      return res.status(400).json({ success: false, error: 'Invalid phone number.' });
    }

    // Clean base64 string if it contains data URL prefix (strip ;filename=... from jsPDF datauristring)
    let cleanBase64 = base64;
    let resolvedMime = mimetype || 'application/pdf';

    if (base64.startsWith('data:')) {
      const parts = base64.split(';base64,');
      if (parts.length >= 2) {
        resolvedMime = parts[0].replace('data:', '').split(';')[0].trim() || resolvedMime;
        cleanBase64 = parts[1];
      }
    }

    const media = new MessageMedia(
      resolvedMime,
      cleanBase64,
      filename || (resolvedMime.includes('image') ? 'Invoice.jpg' : 'Invoice.pdf')
    );

    console.log(`📤 Sending file to ${chatId} (${filename || 'Invoice'}, ${resolvedMime})...`);
    const sendStartedAt = Date.now();

    const sentMessage = await withPromiseTimeout(
      client.sendMessage(chatId, media, {
        caption: caption || '',
        sendMediaAsDocument: resolvedMime.includes('pdf'),
        sendSeen: false,
      }),
      55000,
      'WhatsApp file send'
    );

    const msgId = extractSerializedId(sentMessage?.id) || 'sent_' + Date.now();
    console.log(`✅ File sent successfully to ${chatId} in ${Date.now() - sendStartedAt}ms! Message ID: ${msgId}`);

    res.json({
      success: true,
      messageId: msgId,
      phone: chatId,
    });
  } catch (error) {
    return handleSendError(res, 'sending WhatsApp file', error);
  }
});

// 4. Send Plain Text Message
app.post('/send-text', async (req, res) => {
  try {
    const { phone, message } = req.body;

    if (!clientReady || !client) {
      return res.status(503).json({
        success: false,
        error: 'WhatsApp Bridge is not connected yet.',
      });
    }

    if (!phone || !message) {
      return res.status(400).json({ success: false, error: 'Phone and message are required.' });
    }

    const chatId = await resolveWhatsAppChatId(phone);
    if (!chatId) {
      return res.status(400).json({ success: false, error: 'Invalid phone number.' });
    }

    const sentMessage = await withPromiseTimeout(
      client.sendMessage(chatId, message, { sendSeen: false }),
      25000,
      'WhatsApp text send'
    );
    const msgId = extractSerializedId(sentMessage?.id) || 'sent_' + Date.now();
    res.json({ success: true, messageId: msgId });
  } catch (error) {
    return handleSendError(res, 'sending WhatsApp text', error);
  }
});

// Start Express server and initialize WhatsApp client
const server = app.listen(PORT, '0.0.0.0', async () => {
  console.log(`\n======================================================`);
  console.log(`🚀 Zamzam WhatsApp Bridge running at: http://localhost:${PORT}`);
  console.log(`📱 QR Code Web Page: http://localhost:${PORT}/qr`);
  console.log(`🔍 Status Check: http://localhost:${PORT}/status`);
  console.log(`🔄 Session Reset: http://localhost:${PORT}/reset`);
  console.log(`======================================================\n`);

  console.log('⏳ Starting WhatsApp Web browser session...');
  terminateOrphanedWwebjsBrowser();
  cleanupStaleSessionLocks();
  startClientSession();
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.warn(`⚠️ [WhatsApp Bridge] Port ${PORT} is already in use by an active instance. Exiting secondary process to prevent conflicts.`);
    process.exit(0);
  }
});

let shuttingDown = false;
async function shutdownBridge() {
  if (shuttingDown) return;
  shuttingDown = true;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  try {
    server.close();
  } catch {}
  if (client) {
    try {
      await Promise.race([
        client.destroy(),
        new Promise((resolve) => setTimeout(resolve, 4800)),
      ]);
    } catch {}
  }
  process.exit(0);
}

process.on('SIGINT', shutdownBridge);
process.on('SIGTERM', shutdownBridge);
if (process.env.ZAMZAM_WA_PARENT_WATCH === '1') {
  process.stdin.resume();
  process.stdin.on('end', shutdownBridge);
  process.stdin.on('close', shutdownBridge);
}
