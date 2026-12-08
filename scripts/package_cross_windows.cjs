const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '..');
process.chdir(root);
process.env.ELECTRON_BUILDER_CACHE = path.join(root, 'build', 'builder-cache');
process.env.ELECTRON_CACHE = path.join(root, 'build', 'electron-cache');
const { build, Platform, Arch } = require('electron-builder');
const config = require('../package.json').build;
if (!fs.existsSync(path.join(root, 'build/runtime-windows/zamzam-backend/python.exe'))) {
  throw new Error('Prepare the Windows embedded runtime first.');
}
build({ targets: Platform.WINDOWS.createTarget(['nsis'], Arch.x64), publish: 'never', config: {
  ...config,
  win: { ...config.win, signAndEditExecutable: false },
  extraResources: config.extraResources.map(resource => resource.to === 'backend'
    ? { from: 'build/runtime-windows/zamzam-backend', to: 'backend' } : resource),
} }).then(files => console.log(files.join('\n'))).catch(error => { console.error(error); process.exitCode = 1; });
