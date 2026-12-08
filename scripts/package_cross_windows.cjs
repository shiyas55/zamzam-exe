const { spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '..');
process.chdir(root);
process.env.ELECTRON_BUILDER_CACHE = path.join(root, 'build', 'builder-cache');
process.env.ELECTRON_CACHE = path.join(root, 'build', 'electron-cache');
const { build, Platform, Arch } = require('electron-builder');
const baseBuild = require('../package.json').build;
if (!fs.existsSync(path.join(root, 'build/runtime-windows/zamzam-backend/python.exe'))) {
  throw new Error('Prepare the Windows embedded runtime first.');
}
// Keep build/runtime-windows/zamzam-backend/app synchronized with current backend source.
const syncResult = spawnSync(
  path.join(root, 'build/cross-python', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'),
  ['scripts/prepare_cross_windows.py'],
  { cwd: root, stdio: 'inherit', shell: false },
);
if (syncResult.status !== 0) process.exit(syncResult.status || 1);

fs.rmSync(path.join(root, 'release/win-unpacked'), { recursive: true, force: true });
build({ targets: Platform.WINDOWS.createTarget(['nsis'], Arch.x64), publish: 'never', config: {
  ...baseBuild,
  extends: null,
  win: { ...baseBuild.win, signAndEditExecutable: false },
  extraResources: baseBuild.extraResources.map(resource => resource.to === 'backend'
    ? { from: 'build/runtime-windows/zamzam-backend', to: 'backend' } : resource),
} }).then(files => console.log(files.join('\n'))).catch(error => { console.error(error); process.exitCode = 1; });
