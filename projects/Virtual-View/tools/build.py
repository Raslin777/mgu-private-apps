"""Build a reproducible SDK-free ID7 package and MGU Store release catalog."""
import argparse
import gzip
import hashlib
import io
import json
from pathlib import Path
import shutil
import struct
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


def check_receiver(data):
    # Inspect the actual PT_INTERP entry. A matching string elsewhere in
    # the binary says nothing about which loader the kernel will start.
    if data[:6] != b'\x7fELF\x02\x01' or struct.unpack_from('<H', data, 18)[0] != 62:
        raise ValueError('Expected a Linux x86-64 receiver')
    offset, = struct.unpack_from('<Q', data, 32)
    stride, count = struct.unpack_from('<HH', data, 54)
    loaders = []
    for i in range(count):
        kind, _, pos, _, _, size = struct.unpack_from('<IIQQQQ', data, offset + stride*i)
        if kind == 3:
            loaders.append(data[pos:pos+size])
    if loaders != [b'/lib/ld-linux-x86-64.so.2\0']:
        raise ValueError('Wrong iDrive 7 receiver loader: ' + repr(loaders)[:120])
    service = (ROOT / 'native/units/virtual-view-feed.service').read_text().splitlines()
    if 'StandardInput=file:/var/opt/public/oap/oap_12201/data/apps/virtual_view.json' not in service:
        raise ValueError('Missing receiver registration input')


def package_receiver(out, version):
    native = ROOT / 'native'
    spec = json.loads((native / 'component.json').read_text())
    assert spec['version'] == version and spec['kind'] == 'tool'
    exe = ROOT / '.cache/receiver'
    check_receiver(exe.read_bytes())
    files = [exe, native / 'LICENSE-OpenH264', native / 'LICENSE-Intel', ROOT / 'LICENSE']
    spec['files'], spec['units'] = [], []
    dest = out / (spec['id'] + '@' + version + '.tgz')
    with dest.open('wb') as raw, gzip.GzipFile(filename='', mode='wb', fileobj=raw, mtime=0) as gz:
        with tarfile.open(fileobj=gz, mode='w') as tar:
            def add(name, data, mode=0o644):
                info = tarfile.TarInfo(name)
                info.size, info.mode = len(data), mode
                tar.addfile(info, io.BytesIO(data))
            for src in files:
                name = spec['id'] if src == exe else src.name
                mode = '0755' if src == exe else '0644'
                spec['files'].append(dict(path=name, mode=mode, sha256=digest(src)))
                add('files/' + name, src.read_bytes(), int(mode, 8))
            for ext in ['socket', 'service']:
                unit = spec['id'] + '.' + ext
                spec['units'].append(dict(name=unit))
                add('units/' + unit, (native / 'units' / unit).read_bytes())
            add('component.json', (json.dumps(spec, indent=2) + '\n').encode())
    with tarfile.open(dest) as archive:
        for item in spec['files']:
            info = archive.getmember('files/' + item['path'])
            assert info.mode == int(item['mode'], 8)
            assert hashlib.sha256(archive.extractfile(info).read()).hexdigest() == item['sha256']
    return dest, spec


def build(kit):
    target = kit / 'apps' / APP
    shutil.copytree(ROOT / 'apps' / APP, target)
    subprocess.run(['node', ROOT / 'tools/icon.cjs', kit / 'kit/runtime', target / 'icon.png'], check=True)
    builder = kit / 'kit/tools/build.py'
    # Modify only the disposable pinned checkout.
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
    pkg.update(mguHmi=['ID7'], license='MIT', title='Virtual View', requires={'virtual-view-feed': pkg['version']})
    meta.write_text(json.dumps(pkg, indent=2) + '\n')
    for name in ['NOTICE.md', 'LICENSE']:
        shutil.copy2(ROOT / name, stage)
    shutil.copy2(kit / 'LICENSE', stage / 'LICENSE-app-kit')
    js = stage / 'javascript'
    for p in sorted(js.glob('*.js')):
        subprocess.run(['node', '--check', p], check=True)
    subprocess.run(['node', ROOT / 'tests/check.cjs', js], check=True)
    if args.app_only:
        return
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
    tool, spec = package_receiver(out, pkg['version'])
    feed = dict(title=spec['title'], description=spec['description'], author=pkg['author'])
    listing = out / 'mgu-store.json'
    listing.write_text(json.dumps({'apps': {APP: info, spec['id']: feed}}, indent=2) + '\n')
    catalog = out / 'catalog.json'
    tag = 'virtual-view-v' + pkg['version']
    base = 'https://github.com/Raslin777/mgu-private-apps/releases/download/' + tag + '/'
    def manifest(online):
        def artifact(p):
            return dict(name=p.name, size=p.stat().st_size, sha256=digest(p),
                        url=base + quote(p.name) if online else p.name)
        app = dict(info, id=APP, version=pkg['version'], kind='app', mguHmi=['ID7'],
                   uninstallable=True, requires=pkg['requires'], artifact=artifact(asset))
        helper = dict(feed, id=spec['id'], version=spec['version'], kind='tool', mguHmi=['ID7'],
                      optional=True, uninstallable=True, requires=spec['requires'], artifact=artifact(tool))
        return (json.dumps(dict(schema=2, components=[app, helper]), indent=2) + '\n').encode()
    catalog.write_bytes(manifest(True))
    screenshot = out / ('Virtual-View-' + pkg['version'] + '.png')
    subprocess.run(['node', ROOT / 'tools/preview.cjs', js, screenshot], check=True)
    files = [asset, tool, icon, listing, catalog, screenshot]
    (out / 'SHA256SUMS.txt').write_text(''.join(digest(p) + '  ' + p.name + '\n' for p in files))
    print(asset.name, digest(asset))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--kit', type=Path, help='Local app kit repository containing the pinned commit')
    parser.add_argument('--app-only', action='store_true', help='Run app checks without packaging a release')
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix='virtual-view-') as tmp:
        folder = Path(tmp)
        subprocess.run(['git', 'init', '-q', folder], check=True)
        subprocess.run(['git', '-C', folder, 'fetch', '-q', '--depth=1',
                        str(args.kit.resolve()) if args.kit else URL, REV], check=True)
        subprocess.run(['git', '-C', folder, '-c', 'core.autocrlf=false', 'checkout', '-q', '--detach', REV], check=True)
        build(folder)
