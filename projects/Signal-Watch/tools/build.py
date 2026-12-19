"""Build the SDK-free release with the pinned iDrive app kit."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parents[1]
APP = 'signal_watch'
REV = 'ae2776251708a2aa32d6a78d62c9c619931f39ba'
URL = 'https://github.com/cauliflowermossgrape/idrive7-apps.git'


def build(kit, previous):
    # Work in a disposable checkout. As in Button Tester, the Store supplies
    # its own stock SDK, so omit the kit's SDK prerequisite and copy steps.
    shutil.copytree(ROOT / 'apps' / APP, kit / 'apps' / APP)
    subprocess.run(['node', ROOT / 'tools' / 'icon.cjs', kit / 'kit' / 'runtime',
                    kit / 'apps' / APP / 'icon.png'], check=True)
    builder = kit / 'kit' / 'tools' / 'build.py'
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
    pkg = stage / 'package.json'
    meta = json.loads(pkg.read_text(encoding='utf-8'))
    meta.update(mguHmi=['ID7'], license='MIT')
    pkg.write_text(json.dumps(meta, indent=2) + '\n', encoding='utf-8')
    if (stage / 'node_modules' / 'oap-sdk').exists():
        raise RuntimeError('SDK must be absent')
    for name in ['NOTICE.md', 'LICENSE']:
        shutil.copy2(ROOT / name, stage)
    shutil.copytree(ROOT / 'LICENSES', stage / 'LICENSES')
    js = stage / 'javascript'
    subprocess.run(['node', ROOT / 'tests' / 'watch.cjs', js], check=True)
    out = ROOT / 'dist'
    out.mkdir(exist_ok=True)
    shutil.copy2(kit / 'apps' / APP / 'icon.png', out / (APP + '.png'))
    listing = json.loads(previous.read_text(encoding='utf-8')) if previous else {'apps': {}}
    listing['apps'][APP] = {
        'title': 'Signal Watch', 'description': meta['description'], 'author': meta['author'],
        'icon': APP + '.png', 'iconSha256': hashlib.sha256((out / (APP + '.png')).read_bytes()).hexdigest(),
    }
    (out / 'mgu-store.json').write_text(json.dumps(listing, indent=2) + '\n', encoding='utf-8')
    asset = out / (APP + '@' + meta['version'] + '.tgz')
    with tarfile.open(asset, 'w:gz') as tar:
        tar.add(stage, arcname='package')
    print(asset, hashlib.sha256(asset.read_bytes()).hexdigest())


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--kit', type=Path, help='Local git repository with the pinned commit')
    parser.add_argument('--previous', type=Path, help='Merge previous mgu-store.json entries for this repository')
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix='sw-') as tmp:
        folder = Path(tmp)
        subprocess.run(['git', 'init', '-q', folder], check=True)
        subprocess.run(['git', '-C', folder, 'fetch', '-q', '--depth=1',
                        str(args.kit.resolve()) if args.kit else URL, REV], check=True)
        subprocess.run(['git', '-C', folder, 'checkout', '-q', '--detach', REV], check=True)
        build(folder, args.previous)
