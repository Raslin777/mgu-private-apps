"""Build My Cluster with the app kit of the idv7lol repository it is made from, without BMW's SDK."""
from pathlib import Path
import argparse
import json
import shutil
import subprocess
import sys
import tarfile

ROOT = Path(__file__).resolve().parents[1]
APP = 'my_cluster'
# The kit is taken from the same commit of idv7lol that the app's unchanged modules are from.
REPOSITORY = 'https://github.com/ALMSTRA/idv7lol.git'
REVISION = '28098e2965a56a27e43cd6008da9665658d2185d'
# All the build needs of that repository: its kit and its licence files.
NEEDED = ['/kit/', '/LICENSES/', '/LICENSE', '/.gitattributes']


def fetch(kit):
    """The kit's files at REVISION, and nothing else of the repository's files."""
    git = ['git', '-c', 'core.autocrlf=false', '-c', 'credential.helper=']
    kit.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(git + ['clone', '--quiet', '--filter=blob:none', '--no-checkout', REPOSITORY, str(kit)], check=True)
    subprocess.run(['git', '-C', str(kit), 'config', 'core.autocrlf', 'false'], check=True)
    subprocess.run(['git', '-C', str(kit), 'sparse-checkout', 'init', '--no-cone'], check=True)
    (kit / '.git' / 'info' / 'sparse-checkout').write_text('\n'.join(NEEDED) + '\n', encoding='utf-8', newline='\n')
    subprocess.run(git + ['-C', str(kit), 'checkout', '--quiet', '--detach', REVISION], check=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--kit', type=Path, default=ROOT / '.cache' / 'idv7lol')
    args = parser.parse_args()
    kit = args.kit.resolve()
    if not kit.exists():
        fetch(kit)
    revision = subprocess.check_output(['git', '-C', str(kit), 'rev-parse', 'HEAD'], text=True).strip()
    if revision != REVISION:
        raise SystemExit('Unexpected idv7lol revision: ' + revision)
    if subprocess.check_output(['git', '-C', str(kit), 'status', '--porcelain', '--', 'kit'], text=True).strip():
        raise SystemExit('The kit in ' + str(kit) + ' is not as it is at ' + REVISION)
    for target in (kit / 'apps' / APP, kit / 'dist' / APP):
        if target.is_symlink() or not target.resolve().is_relative_to(kit):
            raise SystemExit('Build cleanup would leave the kit: ' + str(target))
        shutil.rmtree(target, ignore_errors=True)
    spec = json.loads((ROOT / 'apps' / APP / 'app.json').read_text(encoding='utf-8'))
    if spec.get('assets'):
        raise SystemExit('The app must not name files to download at build time')
    shutil.copytree(ROOT / 'apps' / APP, kit / 'apps' / APP)
    sys.path.insert(0, str(kit / 'kit' / 'tools'))
    source = (kit / 'kit' / 'tools' / 'build.py').read_text(encoding='utf-8')
    # The kit's builder copies BMW's SDK into the package. That part is taken
    # out: the SDK is not ours to hand on, and the head unit has its own.
    start = source.index('    if not preview_only and not all(')
    end = source.index('    adir =', start)
    source = source[:start] + source[end:]
    for line in (
        "    os.makedirs(os.path.join(src, 'node_modules', 'oap-sdk'))\n",
        "    shutil.copy(os.path.join(SDK, 'index.js'), os.path.join(src, 'node_modules', 'oap-sdk', 'index.js'))\n",
        "    shutil.copy(os.path.join(SDK, 'package.json'), os.path.join(src, 'node_modules', 'oap-sdk', 'package.json'))\n",
    ):
        if source.count(line) != 1:
            raise SystemExit('Pinned builder SDK stanza changed')
        source = source.replace(line, '', 1)
    module = {'__file__': str(kit / 'kit' / 'tools' / 'build.py'), '__name__': 'my_cluster_builder'}
    exec(compile(source, module['__file__'], 'exec'), module)
    module['build'](APP)
    stage = kit / 'dist' / APP / 'source'
    package_file = stage / 'package.json'
    package = json.loads(package_file.read_text(encoding='utf-8'))
    package['mguHmi'] = ['ID7']
    if package.get('mguAppStartType') != 'autostart':
        raise SystemExit('The package is not marked to start with the head unit')
    if package.get('mguInternet'):
        raise SystemExit('The package must not ask for internet')
    package_file.write_text(json.dumps(package, indent=2) + '\n', encoding='utf-8', newline='\n')
    # The kit's build copies the kit's own translation tables for all its apps into every package. The running app
    # never reads them (it reads kit/locale.json, which is made for English here), so they stay out of this package.
    tables = stage / 'javascript' / 'kit' / 'locales'
    if tables.is_symlink() or not tables.resolve().is_relative_to(stage.resolve()):
        raise SystemExit('The translation tables are not where they are expected: ' + str(tables))
    shutil.rmtree(tables, ignore_errors=True)
    locale = json.loads((stage / 'javascript' / 'kit' / 'locale.json').read_text(encoding='utf-8'))
    if locale.get('language') != 'en' or locale.get('strings'):
        raise SystemExit('The package is not the English one: its translation tables may be needed')
    # The same goes for the kit's dictionary of log words, again of all its apps, which its page "log as QR codes"
    # compresses with. Without the file that page compresses plainly (kit/runtime/qrlog.js: "d0"), which the
    # kit's own decoder reads too.
    if 'catch (e) { dict = false; }' not in (stage / 'javascript' / 'kit' / 'qrlog.js').read_text(encoding='utf-8'):
        raise SystemExit('The kit no longer runs without its dictionary of log words')
    for words in sorted((stage / 'javascript' / 'kit').glob('qrlog-dict-*.txt')):
        words.unlink()
    shutil.copy2(ROOT / 'apps' / APP / 'NOTICE', stage / 'NOTICE')
    shutil.copy2(ROOT / 'LICENSE', stage / 'LICENSE')
    shutil.copytree(ROOT / 'LICENSES', stage / 'LICENSES')
    for path in sorted((stage / 'javascript').rglob('*.js')):
        subprocess.run(['node', '--check', str(path)], check=True)
    if (stage / 'node_modules').exists():
        raise SystemExit('BMW SDK must not be bundled')
    output = ROOT / 'dist'
    output.mkdir(exist_ok=True)
    asset = output / (APP + '@' + package['version'] + '.tgz')
    with tarfile.open(asset, 'w:gz') as archive:
        archive.add(stage, arcname='package')
    print('SDK-free, not car-tested: ' + str(asset))


if __name__ == '__main__':
    main()
