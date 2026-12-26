"""Write the MGU Store release files beside the built package: icon, store text, catalog and checksums."""
from pathlib import Path
from urllib.parse import quote
import argparse
import hashlib
import json
import tarfile

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--base-url', required=True, help='HTTPS address the release files will have')
args = parser.parse_args()
if not args.base_url.startswith('https://'):
    raise SystemExit('HTTPS release base URL required')
base = args.base_url.rstrip('/') + '/'
spec = json.loads((ROOT / 'apps' / 'ghost_race' / 'app.json').read_text(encoding='utf-8'))
app, version, dist = spec['id'], spec['version'], ROOT / 'dist'
asset, icon = dist / (app + '@' + version + '.tgz'), dist / (app + '_icon.png')
with tarfile.open(asset, 'r:gz') as archive:
    package = json.load(archive.extractfile('package/package.json'))
    if (package['name'], package['version'], package['mguHmi']) != (app, version, ['ID7']):
        raise SystemExit('Unexpected package identity or HMI')
    if package.get('mguInternet') is not True or any('oap-sdk' in n for n in archive.getnames()):
        raise SystemExit('Check uplink access and SDK exclusion')
    icon.write_bytes(archive.extractfile('package/rhmiData/variantGroups/Common/images/' + icon.name).read())


def digest(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()


def write(name, data):
    # Unix line endings on every system: "sha256sum -c" rejects a checksum file with Windows ones.
    file = dist / name
    file.write_bytes((json.dumps(data, indent=2) + '\n').encode('utf-8'))
    return file


details = dict(title='Ghost Race', author='Raslin777', icon=icon.name, iconSha256=digest(icon),
               description='Race a stock car or another driver\'s saved run: 0-60, 1/8 mile, 1/4 mile and 60-130 mph, with start lights, '
                           'a time slip, groups, an online leaderboard and Bimmer Race Night: brackets and best-run nights with friends. For a drag strip or a closed course only.')
store = write('mgu-store.json', {'apps': {app: details}})
catalog = write('catalog.json', {'schema': 2, 'components': [{
    **details, 'icon': base + icon.name, 'id': app, 'kind': 'app', 'version': version, 'uninstallable': True, 'mguHmi': package['mguHmi'],
    'artifact': {'name': asset.name, 'url': base + quote(asset.name, safe=''), 'size': asset.stat().st_size, 'sha256': digest(asset)},
}]})
(dist / 'SHA256SUMS.txt').write_bytes(''.join(digest(f) + '  ' + f.name + '\n' for f in (asset, store, icon, catalog)).encode('ascii'))
print(catalog)
