const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
process.chdir(root);
if (process.platform !== 'win32' || process.arch !== 'x64') {
  console.error('A real Windows x64 build is required. Run npm run dist on Windows with Node.js 24 and Python 3.12, or use the included Windows build workflow.');
  process.exit(1);
}
function run(cmd, args, env = {}) {
  const result = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env }, shell: false });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}
// npm's JS entry point avoids shell quoting and paths with spaces on Windows.
const npmCli = process.env.npm_execpath;
run(process.execPath, [npmCli, 'ci', '--no-audit', '--no-fund']);
run(process.execPath, [npmCli, 'ci', '--prefix', 'frontend', '--no-audit', '--no-fund']);
run(process.execPath, [npmCli, 'ci', '--prefix', 'whatsapp-bridge', '--omit=dev', '--no-audit', '--no-fund'], { PUPPETEER_SKIP_DOWNLOAD: 'true' });
run(process.execPath, [npmCli, '--prefix', 'frontend', 'run', 'build']);
run('py', ['-3.12', '-m', 'venv', 'build/python']);
const python = path.join(root, 'build/python/Scripts/python.exe');
run(python, ['-m', 'pip', 'install', '-r', 'backend/requirements-desktop.lock', 'pyinstaller==6.22.3']);
run(python, ['backend/manage.py', 'test', 'tests', '--settings=config.settings.test', '--noinput']);
run(python, ['scripts/prepare_windows.py']);
run(python, ['-m', 'PyInstaller', '--noconfirm', '--clean', '--distpath', 'build/runtime', '--workpath', 'build/pyinstaller', 'desktop/backend.spec'], { DJANGO_SETTINGS_MODULE: 'config.settings.test' });
run(python, ['scripts/smoke_runtime.py', '--packaged']);
run(process.execPath, [path.join(root, 'node_modules/electron-builder/cli.js'), '--win', 'nsis', '--x64', '--publish', 'never']);
if (!fs.existsSync(path.join(root, 'release/zamzam-Setup.exe'))) throw new Error('Installer artifact is missing.');
console.log('Created release/zamzam-Setup.exe. Verify installation and printing on a clean Windows PC before distribution.');
