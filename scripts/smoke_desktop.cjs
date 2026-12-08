const { _electron: electron, expect } = require('@playwright/test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'zamzam-ui-'));
  const env = { ...process.env, ZAMZAM_DATA_DIR: data };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ args: [path.resolve('.')], env, timeout: 180000 });
  app.process().stderr.on('data', data => process.stderr.write(data));
  console.log('Electron launched; waiting for workspace window.');
  try {
    const page = await app.firstWindow({ timeout: 180000 });
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    await expect(page.getByRole('heading', { name: 'Create your workspace' })).toBeVisible();
    fs.mkdirSync('review', { recursive: true });
    await page.screenshot({ path: 'review/workspace-setup.png' });
    await page.getByLabel('Business name').fill('Zamzam UI Test');
    await page.getByLabel('Owner username').fill('ui-owner');
    await page.getByLabel('Owner password', { exact: true }).fill('SecureOwnerPassword!123');
    await page.getByLabel('Confirm password').fill('SecureOwnerPassword!123');
    await page.getByLabel('Settings PIN').fill('5678');
    await page.getByRole('button', { name: 'Create & open workspace' }).click();
    await page.getByPlaceholder('Enter username').fill('ui-owner');
    await page.getByPlaceholder('Enter password', { exact: true }).fill('SecureOwnerPassword!123');
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();
    await expect(page).toHaveURL(/\/owner/);
    const origin = new URL(page.url()).origin;
    await page.goto(`${origin}/owner/settings?tab=database`);
    // Settings retain the original app's PIN gate.
    const pin = page.locator('input[maxlength="4"]').first();
    await pin.fill('5678');
    await expect(page.getByRole('heading', { name: 'Local database & hourly backup' })).toBeVisible();
    await page.screenshot({ path: 'review/database-backup.png', fullPage: true });
    const exportPath = path.join(data, 'ui-export.json');
    await app.evaluate(({ app, session }, destination) => {
      app.__testDownloadState = 'waiting';
      session.defaultSession.once('will-download', (_event, item) => {
        item.setSavePath(destination);
        item.once('done', (_done, state) => { app.__testDownloadState = state; });
      });
    }, exportPath);
    await page.getByRole('button', { name: 'Download JSON now' }).click();
    await expect.poll(() => app.evaluate(({ app }) => app.__testDownloadState), { timeout: 30000 }).toBe('completed');
    const backup = JSON.parse(fs.readFileSync(exportPath, 'utf8'));
    if (backup.format !== 'zamzam-desktop-json' || backup.record_count < 1) throw new Error('Invalid JSON download');
    if (errors.length) throw new Error(errors.join('\n'));
    console.log('PASS: Electron onboarding, owner login, settings PIN, backup screen, JSON download, no uncaught renderer errors');
  } finally {
    await app.close();
    fs.rmSync(data, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
