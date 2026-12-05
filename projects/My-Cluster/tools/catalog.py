"""Write the release catalog and checksums for the already-built app.

Nothing is uploaded: this only writes dist/catalog.json and
dist/SHA256SUMS.txt, which a release then carries beside the package.
"""
from pathlib import Path
from urllib.parse import quote
import argparse
import hashlib
import json

ROOT = Path(__file__).resolve().parents[1]
APP = 'my_cluster'
parser = argparse.ArgumentParser()
parser.add_argument('--base-url', required=True)
args = parser.parse_args()
if not args.base_url.startswith('https://'):
    raise SystemExit('HTTPS release base URL required')
manifest = json.loads((ROOT / 'apps' / APP / 'app.json').read_text(encoding='utf-8'))
version = manifest['version']
dist = ROOT / 'dist'
asset = dist / (APP + '@' + version + '.tgz')
digest = hashlib.sha256(asset.read_bytes()).hexdigest()
catalog = {'schema': 2, 'components': [{
    'id': APP, 'kind': 'app', 'version': version,
    'title': 'My Cluster (not car-tested)', 'mguHmi': ['ID7'], 'uninstallable': True,
    'artifact': {'name': asset.name, 'url': args.base_url.rstrip('/') + '/' + quote(asset.name, safe=''),
                 'size': asset.stat().st_size, 'sha256': digest},
    # what draws on the cluster for this app, and the store part that installs it: as idv7lol asks for them
    'requires': manifest['requires'],
}]}
target = dist / 'catalog.json'
# Unix line endings on every system: "sha256sum -c" rejects a checksum file with Windows ones.
target.write_text(json.dumps(catalog, indent=2) + '\n', encoding='utf-8', newline='\n')
(dist / 'SHA256SUMS.txt').write_text(digest + '  ' + asset.name + '\n' +
    hashlib.sha256(target.read_bytes()).hexdigest() + '  catalog.json\n', encoding='utf-8', newline='\n')
print(target)
