"""Build a reproducible SDK-free ID7 package and MGU Store release catalog."""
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
    # Modify only the disposable pinned checkout.
    code = builder.read_text(encoding='utf-8')
    # The pinned kit replaces the entire HMIContext proxy when adding language
    # support. Merge the language field so currentGraphicalContext survives.
    hmi = 'de.bmw.infotainment.hmi.hmicontext.HMIContext'
    first = code.index(f"        spec.setdefault('signals', {{}})['{hmi}'] = {{")
    end = code.index('    manifest = manifest_for', first)
    code = code[:first] + f"        spec['signals']['{hmi}']['currentDisplayLanguage'] = 'rs'\n" + code[end:]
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
    pkg.update(mguHmi=['ID7'], license='MIT', title='Virtual View', requires={})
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
    catalog = out / 'catalog.json'
    tag = 'virtual-view-v' + pkg['version']
    base = 'https://github.com/Raslin777/mgu-private-apps/releases/download/' + tag + '/'
    artifact = dict(name=asset.name, size=asset.stat().st_size, sha256=digest(asset),
                    url=base + quote(asset.name))
    app = dict(info, id=APP, version=pkg['version'], kind='app', mguHmi=['ID7'],
               uninstallable=True, requires={}, artifact=artifact)
    catalog.write_text(json.dumps(dict(schema=2, components=[app]), indent=2) + '\n')
    screenshot = out / ('Virtual-View-' + pkg['version'] + '.png')
    subprocess.run(['node', ROOT / 'tools/preview.cjs', js, screenshot], check=True)
    files = [asset, icon, listing, catalog, screenshot]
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
        subprocess.run(['git', '-C', folder, '-c', 'core.autocrlf=false', 'checkout', '-q', '--detach', REV], check=True)
        build(folder)
