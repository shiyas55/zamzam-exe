// Build an unsigned Windows installer from prebuilt vendor Windows binaries.
// This does not substitute for a Windows installation test.
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
process.chdir(root);
function run(command, args, env = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', env: { ...process.env, ...env }, shell: false });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}
const npmCli = process.env.npm_execpath;
if (!npmCli) throw new Error('Run this command with npm run dist:cross.');
run(process.execPath, [npmCli, 'ci', '--no-audit', '--no-fund']);
run(process.execPath, [npmCli, 'ci', '--prefix', 'frontend', '--no-audit', '--no-fund']);
run(process.execPath, [npmCli, 'ci', '--prefix', 'whatsapp-bridge', '--omit=dev', '--no-audit', '--no-fund'], { PUPPETEER_SKIP_DOWNLOAD: 'true' });
run(process.execPath, [npmCli, 'run', 'build']);
run(process.env.ZAMZAM_BUILD_PYTHON || 'python3.14', ['-m', 'venv', 'build/cross-python']);
const python = path.join(root, 'build/cross-python', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
run(python, ['-m', 'pip', 'install', '-r', 'backend/requirements-desktop.lock']);
run(python, ['backend/manage.py', 'test', 'tests', '--settings=config.settings.test', '--noinput']);
run(python, ['-m', 'pip', 'download', '-r', 'backend/requirements-desktop.lock', '--dest', 'build/win-wheels',
  '--platform', 'win_amd64', '--python-version', '3.14', '--implementation', 'cp', '--abi', 'cp314', '--abi', 'abi3', '--abi', 'none', '--only-binary=:all:']);
run(python, ['scripts/prepare_cross_windows.py']);
run(process.execPath, ['scripts/package_cross_windows.cjs']);
