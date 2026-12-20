"""Prepare MGU Store release assets beside the built ID7 package."""
from pathlib import Path
from urllib.parse import quote
import hashlib
import json
import tarfile

root = Path(__file__).resolve().parents[1]
dist = root / 'dist'
spec = json.loads((root / 'apps/cluster_3d/app.json').read_text(encoding='utf-8'))
app, version = spec['id'], spec['version']
base = 'https://github.com/Raslin777/mgu-private-apps/releases/download/cluster-3d-v' + version + '/'
asset = dist / (app + '@' + version + '.tgz')
icon = dist / (app + '_icon.png')
with tarfile.open(asset, 'r:gz') as archive:
    package = json.load(archive.extractfile('package/package.json'))
    if (package['name'], package['version'], package['mguHmi']) != (app, version, ['ID7']):
        raise SystemExit('Unexpected package identity or HMI')
    if package.get('mguInternet') is not True or any('oap-sdk' in n for n in archive.getnames()):
        raise SystemExit('Check uplink access and SDK exclusion')
    icon.write_bytes(archive.extractfile('package/rhmiData/variantGroups/Common/images/' + icon.name).read())


def digest(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()


def write(name, obj):
    file = dist / name
    file.write_bytes((json.dumps(obj, indent=2) + '\n').encode('utf-8'))
    return file


details = dict(title='Cluster 3D', author='Raslin777', icon=icon.name, iconSha256=digest(icon),
               description='iDrive 7 cluster with 11 themes, drive mode selection and adjustable Alpine GT steering. '
                           'Display off by default. Tested locally only.')
metadata = write('mgu-store.json', {'apps': {app: details}})
catalog = write('catalog.json', {'schema': 2, 'components': [{
    **details, 'icon': base + icon.name, 'id': app, 'kind': 'app', 'version': version,
    'requires': spec['requires'], 'uninstallable': True, 'mguHmi': package['mguHmi'],
    'artifact': {'name': asset.name, 'url': base + quote(asset.name, safe=''),
                 'size': asset.stat().st_size, 'sha256': digest(asset)}
}]})
files = [asset, catalog, metadata, icon]
(dist / 'SHA256SUMS.txt').write_bytes(''.join(digest(f) + '  ' + f.name + '\n' for f in files).encode('ascii'))
print(catalog)
