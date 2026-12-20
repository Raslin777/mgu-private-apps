"""Build a reproducible SDK-free ID7 package and offline MGU Store catalog."""
import argparse
import gzip
import hashlib
import io
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
import zipfile
from urllib.parse import quote
from xml.etree.ElementTree import fromstring

ROOT = Path(__file__).resolve().parents[1]
APP = 'virtual_view'
REV = 'ae2776251708a2aa32d6a78d62c9c619931f39ba'
URL = 'https://github.com/cauliflowermossgrape/idrive7-apps.git'


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def bundle(stage, output):
    with output.open('wb') as raw, gzip.GzipFile(filename='', mode='wb', fileobj=raw, mtime=0) as gz:
        with tarfile.open(fileobj=gz, mode='w') as tar:
            for item in sorted(stage.rglob('*')):
                if item.is_symlink():
                    raise ValueError('Unexpected symlink ' + str(item))
                if not item.is_file():
                    continue
                payload = item.read_bytes()
                name = 'package/' + item.relative_to(stage).as_posix()
                info = tarfile.TarInfo(name)
                info.size = len(payload)
                tar.addfile(info, io.BytesIO(payload))


def build(kit):
    target = kit / 'apps' / APP
    shutil.copytree(ROOT / 'apps' / APP, target)
    subprocess.run(['node', ROOT / 'tools/icon.cjs', kit / 'kit/runtime', target / 'icon.png'], check=True)
    builder = kit / 'kit/tools/build.py'
    # Disable the SDK prerequisite and copy steps only in this disposable pinned checkout.
    code = builder.read_text(encoding='utf-8')
    start = code.index('    if not preview_only and not all(')
    code = code[:start] + code[code.index('    adir =', start):]
    lines = code.splitlines(keepends=True)
    omit = [line for line in lines if "'node_modules', 'oap-sdk'" in line and
            line.startswith(('    os.makedirs(', '    shutil.copy('))]
    if len(omit) != 3:
        raise RuntimeError('Unexpected SDK packaging steps')
    builder.write_text(''.join(line for line in lines if line not in omit), encoding='utf-8')
    subprocess.run([sys.executable, builder, APP], check=True)
    stage = kit / 'dist' / APP / 'source'
    meta = stage / 'package.json'
    pkg = json.loads(meta.read_text())
    pkg.update(mguHmi=['ID7'], license='MIT', title='Virtual View')
    meta.write_text(json.dumps(pkg, indent=2) + '\n')
    for name in ['NOTICE.md', 'LICENSE']:
        shutil.copy2(ROOT / name, stage)
    shutil.copy2(kit / 'LICENSE', stage / 'LICENSE-app-kit')
    js = stage / 'javascript'
    for p in sorted(js.glob('*.js')):
        subprocess.run(['node', '--check', p], check=True)
    subprocess.run(['node', ROOT / 'tests/check.cjs', js], check=True)
    out = ROOT / 'dist'
    out.mkdir(exist_ok=True)
    icon = out / (APP + '.png')
    shutil.copy2(target / 'icon.png', icon)
    asset = out / (APP + '@' + pkg['version'] + '.tgz')
    bundle(stage, asset)
    with tarfile.open(asset) as archive:
        if any('oap-sdk' in n or 'someip-interfaces.json' in n for n in archive.getnames()):
            raise ValueError('Unexpected SDK or catalog')
        fromstring(archive.extractfile('package/rhmiData/uiDescriptions/ID7/application.xml').read())
        assert json.load(archive.extractfile('package/package.json')) == pkg
    info = dict(title=pkg['title'], description=pkg['description'], author=pkg['author'],
                icon=icon.name, iconSha256=digest(icon))
    listing = out / 'mgu-store.json'
    listing.write_text(json.dumps({'apps': {APP: info}}, indent=2) + '\n')
    entry = dict(info, id=APP, version=pkg['version'], kind='app', mguHmi=['ID7'], uninstallable=True,
                 artifact=dict(name=asset.name, size=asset.stat().st_size, sha256=digest(asset)))
    catalog = out / 'catalog.json'
    tag = 'virtual-view-v' + pkg['version']
    def manifest(url):
        entry['artifact']['url'] = url
        return (json.dumps(dict(schema=2, components=[entry]), indent=2) + '\n').encode()
    usb = out / ('Virtual-View-' + pkg['version'] + '-USB.zip')
    with zipfile.ZipFile(usb, 'w') as z:
        for path in (asset, icon, catalog):
            name = 'mgu-repo/virtual_view/' + path.name
            z.writestr(zipfile.ZipInfo(name), manifest(asset.name) if path == catalog else path.read_bytes())
    catalog.write_bytes(manifest('https://github.com/Raslin777/mgu-private-apps/releases/download/' +
                                 tag + '/' + quote(asset.name)))
    files = [asset, icon, listing, catalog, usb]
    (out / 'SHA256SUMS.txt').write_text(''.join(digest(p) + '  ' + p.name + '\n' for p in files))
    print(asset.name, digest(asset))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--kit', type=Path, help='Local app kit repository containing the pinned commit')
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix='virtual-view-') as tmp:
        folder = Path(tmp)
        subprocess.run(['git', 'init', '-q', folder], check=True)
        subprocess.run(['git', '-C', folder, 'fetch', '-q', '--depth=1',
                        str(args.kit.resolve()) if args.kit else URL, REV], check=True)
        subprocess.run(['git', '-C', folder, 'checkout', '-q', '--detach', REV], check=True)
        build(folder)
