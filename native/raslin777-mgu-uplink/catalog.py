"""Produce a Store catalog with a standalone tool and an optional companion app."""
import argparse
from pathlib import Path
from hashlib import sha256
import json
import shutil
import subprocess
import tarfile
from urllib.parse import quote
from xml.etree.ElementTree import fromstring

ROOT = Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument('app', type=Path, help='Signal Watch TGZ')
parser.add_argument('--store', type=Path, required=True, help='MGU Store source checkout with the updater catalog parser')
parser.add_argument('--previous', type=Path, help='Existing mgu-store.json for the Releases source')
parser.add_argument('--url', default='', help='Public HTTPS artifact directory')
args = parser.parse_args()
STORE = args.store.resolve()
OUT = ROOT.parents[1] / 'dist' / 'signal-watch'
OUT.mkdir(parents=True, exist_ok=True)
if args.url and not args.url.startswith('https://'):
    raise SystemExit('An HTTPS URL is required')
entries = []
spec = json.loads((ROOT/'component.json').read_text())
for p, tool in [(OUT/(spec['id']+'@'+spec['version']+'.tgz'),True),(args.app,False)]:
    with tarfile.open(p) as archive:
        assert len(archive.getnames()) == len(set(archive.getnames()))
        for member in archive:
            assert member.isfile() or member.isdir()
            assert not member.name.startswith('/') and '..' not in member.name.split('/')
            assert 'oap-sdk' not in member.name
        read = lambda name: archive.extractfile(name).read()
        if tool:
            c = json.loads(read('component.json'))
            assert c['id'] == spec['id'] and c['version'] == spec['version']
            for f in c['files']:
                assert sha256(read('files/'+f['path'])).hexdigest() == f['sha256']
            assert c['restart'] == ['raslin777-mgu-uplink.service']
            assert read('units/'+c['restart'][0]).decode().replace('\r\n','\n') == (ROOT/c['restart'][0]).read_text()
            binary = read('files/'+c['id'])
            assert binary[:5] == b'\x7fELF\x02' and binary[18:20] == b'\x3e\x00'
            entry = {k: spec[k] for k in ['id','kind','version','title','description','requires','uninstallable','mguHmi','optional']}
        else:
            c = json.loads(read('package/package.json'))
            assert c['name'] == 'signal_watch' and c['mguHmi'] == ['ID7']
            assert not c.get('mguInternet')
            assert read('package/javascript/oui.js')
            assert read('package/javascript/scan.js')
            fromstring(read('package/rhmiData/uiDescriptions/ID7/application.xml'))
            entry = dict(id=c['name'], kind='app', version=c['version'], title='Signal Watch',
                         mguHmi=['ID7'], description=c['description'], uninstallable=True)
            if p.resolve() != OUT/p.name:
                shutil.copy2(p,OUT)
    assert p.name == entry['id']+'@'+entry['version']+'.tgz'
    url = args.url.rstrip('/')+'/'+quote(p.name) if args.url else p.name
    entry.update(author='Raslin777',artifact=dict(name=p.name,size=p.stat().st_size,
                 sha256=sha256(p.read_bytes()).hexdigest(),url=url))
    entries.append(entry)
listing = json.loads(args.previous.read_text(encoding='utf8')) if args.previous else {'apps': {}}
details = json.loads((args.app.parent/'mgu-store.json').read_text(encoding='utf8'))['apps']['signal_watch']
icon = args.app.parent/'signal_watch.png'
assert details['icon'] == icon.name and details['iconSha256'] == sha256(icon.read_bytes()).hexdigest()
if icon.resolve() != OUT/icon.name:
    shutil.copy2(icon,OUT)
listing['apps']['signal_watch'] = details
listing['apps'][spec['id']] = {k: entries[0][k] for k in ['title','description','author']}
metadata = OUT/'mgu-store.json'
metadata.write_text(json.dumps(listing,indent=2)+'\n',encoding='utf8')
target = OUT/'catalog.json'
target.write_text(json.dumps(dict(schema=2,components=entries),indent=2)+'\n',encoding='utf8')
subprocess.run(['node','-e',"""
const catalog = require('./native/mgu-updater/js/catalog.js');
const {components} = catalog.parse(require('fs').readFileSync(process.argv[1],'utf8'));
if (components.length !== 2) throw Error('missing component');
for (const c of components) {
    if (c.id==='mgu-uplink' || !c.mguHmi.includes('ID7')) throw Error('conflicting component');
    console.log(c.kind, c.id, c.version, c.artifact.sha256);
}
""",str(target)],cwd=STORE,check=True)
assets = [OUT/e['artifact']['name'] for e in entries] + [target,metadata,OUT/icon.name]
(OUT/'SHA256SUMS.txt').write_bytes(''.join(sha256(p.read_bytes()).hexdigest()+'  '+p.name+'\n' for p in assets).encode('ascii'))
