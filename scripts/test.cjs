const { spawnSync } = require('node:child_process');
const path = require('node:path');
const python = process.env.ZAMZAM_PYTHON || path.resolve('.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const result = spawnSync(python, ['backend/manage.py', 'test', 'tests', '--settings=config.settings.test', '--noinput'], { stdio: 'inherit' });
if (result.error) { console.error(result.error.message); process.exit(1); }
process.exit(result.status || 0);
