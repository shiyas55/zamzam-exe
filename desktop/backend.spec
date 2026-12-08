from pathlib import Path
import os
from PyInstaller.utils.hooks import collect_submodules, collect_data_files

root = Path(SPECPATH).parent
os.environ['DJANGO_SETTINGS_MODULE'] = 'config.settings.test'
hidden = []
datas = []
for package in ('django', 'rest_framework', 'rest_framework_simplejwt', 'corsheaders',
                'drf_spectacular', 'cloudinary', 'cloudinary_storage', 'tzdata', 'certifi'):
    hidden += collect_submodules(package)
    datas += collect_data_files(package)
# Explicitly include every project module, including namespace-package apps.
for source in (root / 'backend').rglob('*.py'):
    relative = source.relative_to(root / 'backend').with_suffix('')
    if relative.parts[0] in ('apps', 'config'):
        module = '.'.join(relative.parts)
        hidden.append(module.removesuffix('.__init__'))
a = Analysis([str(root / 'backend/desktop_runtime.py')], pathex=[str(root / 'backend')],
             binaries=[], datas=datas, hiddenimports=hidden, excludes=['tkinter', 'pytest', 'IPython'])
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name='zamzam-backend', console=True)
coll = COLLECT(exe, a.binaries, a.datas, strip=False, upx=False, name='zamzam-backend')
