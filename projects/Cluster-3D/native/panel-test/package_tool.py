"""Build a removable, optional ID7 tool and its complete corresponding source."""
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import subprocess
import tarfile
import zipfile

HERE = Path(__file__).resolve().parent
REV = 'ecc91f4326adc0d878f681dbcd49ec6de4e7fcbc'
BINS = ('cluster-render', 'cluster-render-idrive7')
DROP = '50-cluster-3d-panel-test.conf'


def package(dist, binary_dir, upstream):
    def git(*args):
        return subprocess.check_output(['git', '-C', str(upstream), *args])

    if git('rev-parse', 'HEAD').decode().strip() != REV:
        raise ValueError('Use the pinned idrive-apps checkout')
    patch = (HERE / 'renderer.patch').read_bytes().replace(b'\r\n', b'\n')
    if git('diff', 'HEAD', '--', 'native/cluster-render') != patch:
        raise ValueError('Apply renderer.patch to the pinned source before packaging')
    meta = json.loads((HERE / 'component.json').read_text())
    tool = dict(meta, files=[], units=[], enable=[], restart=[],
                dropins=[dict(unit='cluster-render.service', name=DROP)])
    name = meta['id'] + '@' + meta['version']
    tgz = dist / (name + '.tgz')
    source = dist / (name + '-source.zip')
    files = {f: (binary_dir / f).read_bytes() for f in BINS}
    for data in files.values():
        if data[:6] != b'\x7fELF\x02\x01' or data[18:20] != b'\x3e\x00':
            raise ValueError('Expected Linux x86-64 binaries')
    if b'panel_test_once' not in files[BINS[1]]:
        raise ValueError('Missing native panel test extension')
    native = upstream / 'native/cluster-render'
    files['LICENSE'] = (native / 'LICENSE').read_bytes()
    files['MPL-2.0.txt'] = (native / 'LICENSES/MPL-2.0.txt').read_bytes()
    files['README.md'] = (HERE / 'README.md').read_bytes()
    with tarfile.open(tgz, 'w:gz', format=tarfile.USTAR_FORMAT) as tar:
        def put(path, data, mode=0o644):
            info = tarfile.TarInfo(path)
            info.size, info.mode = len(data), mode
            tar.addfile(info, BytesIO(data))
        for path, data in files.items():
            mode = 0o755 if path in BINS else 0o644
            tool['files'].append(dict(path=path, mode='%04o' % mode, sha256=sha256(data).hexdigest()))
            put('files/' + path, data, mode)
        put('dropins/cluster-render.service.d/' + DROP, (HERE / DROP).read_text().encode())
        put('component.json', json.dumps(tool, indent=2).encode())
    with zipfile.ZipFile(source, 'w', compression=zipfile.ZIP_DEFLATED) as z:
        for rel in git('ls-files', 'native/cluster-render').decode().splitlines():
            z.writestr(rel, (upstream / rel).read_bytes().replace(b'\r\n', b'\n'))
        for rel in ['README.md', 'component.json', DROP, 'renderer.patch', 'package_tool.py']:
            z.writestr('native/panel-test/' + rel, (HERE / rel).read_text().encode())
        workflow = HERE / 'cluster-panel-build.yml'
        if not workflow.exists():
            workflow = HERE.parents[3] / '.github/workflows/cluster-panel-build.yml'
        z.writestr('cluster-panel-build.yml', workflow.read_text().encode())
    return meta, tgz, source
