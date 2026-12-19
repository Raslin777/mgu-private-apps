import hashlib
import io
import json
import tarfile
import unittest

from tools.store_catalog import build


def fixture(version, tool=True):
    tag = 'test-v' + version
    assets = []
    name = 'raslin777-mgu-uplink' if tool else 'signal_watch'
    manifest = {'id': name, 'kind': 'tool'} if tool else {'name': name}
    payload = json.dumps(dict(manifest, version=version)).encode()
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode='w:gz') as archive:
        info = tarfile.TarInfo('component.json' if tool else 'package/package.json')
        info.size = len(payload)
        archive.addfile(info, io.BytesIO(payload))
    package = buf.getvalue()
    assets.append(dict(name=f'{name}@{version}.tgz', data=package, size=len(package),
                       digest='sha256:' + hashlib.sha256(package).hexdigest()))
    return dict(tag_name=tag, assets=assets)


def catalog(*items):
    return build(items, lambda _, f: f['data'])['components']


class StoreCatalogTest(unittest.TestCase):
    def test_tool_and_app_use_different_installed_registries(self):
        tool, app = catalog(fixture('0.3.0'), fixture('0.4.0', tool=False))
        self.assertEqual((tool['id'], tool['kind']), ('raslin777-mgu-uplink', 'tool'))
        self.assertTrue(tool['uninstallable'])
        self.assertEqual((app['id'], app['kind']), ('signal_watch', 'app'))

    def test_latest_stable_numeric_version(self):
        rows = catalog(fixture('0.10.0'), fixture('0.9.9'), dict(fixture('1.0.0'), draft=True),
                       dict(fixture('1.1.0'), prerelease=True))
        self.assertEqual([c['version'] for c in rows], ['0.10.0'])

    def test_digest_and_manifest_are_required(self):
        item = fixture('0.3.0')
        item['assets'][0]['name'] = 'other@0.3.0.tgz'
        with self.assertRaisesRegex(ValueError, 'identity'):
            catalog(item)
        item['assets'][0]['data'] = b'incomplete'
        with self.assertRaisesRegex(ValueError, 'verification'):
            catalog(item)

    def test_wrong_release_type_rejected(self):
        item = fixture('0.3.0')
        data = json.dumps({'components': [{'kind': 'app', 'id': 'raslin777-mgu-uplink',
                                           'version': '0.3.0'}]}).encode()
        item['assets'].append(dict(name='catalog.json', data=data, size=len(data),
                                   digest='sha256:' + hashlib.sha256(data).hexdigest()))
        with self.assertRaisesRegex(ValueError, 'disagrees'):
            catalog(item)


if __name__ == '__main__':
    unittest.main()
