"""Build the Releases source from the newest stable package of each ID."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import re
import subprocess
import tarfile
from urllib.parse import quote, unquote, urlsplit
from urllib.request import urlopen

REPO = 'Raslin777/mgu-private-apps'
PACKAGE = re.compile(r'([a-z0-9][a-z0-9_-]{0,63})@((?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2})\.tgz')


def releases():
    pages = json.loads(subprocess.check_output([
        'gh', 'api', '--paginate', '--slurp', f'repos/{REPO}/releases?per_page=100'
    ]))
    return [r for page in pages for r in page]


def newest(items):
    selected = {}
    for release in items:
        if release.get('draft') or release.get('prerelease') or release['tag_name'] == 'catalog':
            continue
        for asset in release['assets']:
            match = PACKAGE.fullmatch(asset['name'])
            if not match:
                if asset['name'].endswith('.mgu') and '@' in asset['name']:
                    raise ValueError('Publish a Store TGZ for ' + asset['name'])
                continue
            key, version = match.groups()
            rank = tuple(map(int, version.split('.')))
            if key not in selected or rank > selected[key][0]:
                selected[key] = (rank, version, release, asset)
    if not selected:
        raise ValueError('No stable packages found')
    return selected


def url(release, asset):
    tag = quote(release['tag_name'], safe='')
    return f'https://github.com/{REPO}/releases/download/{tag}/' + quote(asset['name'], safe='')


def fetch(release, asset):
    with urlopen(url(release, asset), timeout=60) as response:
        return response.read(asset['size'] + 1)


def build(items, read=fetch):
    cache = {}

    def checked(release, asset):
        key = url(release, asset)
        if key not in cache:
            data = read(release, asset)
            if len(data) != asset['size'] or 'sha256:' + hashlib.sha256(data).hexdigest() != asset['digest']:
                raise ValueError('Release asset failed verification ' + key)
            cache[key] = data
        return cache[key]

    result = []
    for key, (_, version, release, asset) in sorted(newest(items).items()):
        files = {a['name']: a for a in release['assets']}

        def metadata(name):
            return json.loads(checked(release, files[name])) if name in files else {}

        # Read only manifests, never extract or execute code from a release.
        with tarfile.open(fileobj=io.BytesIO(checked(release, asset)), mode='r:gz') as tar:
            manifests = [m for m in tar if m.name in ('component.json', 'package/package.json')]
            if len(manifests) != 1 or not manifests[0].isfile() or manifests[0].size > 1024 ** 2:
                raise ValueError('Invalid package manifest for ' + key)
            pkg = json.load(tar.extractfile(manifests[0]))
            tool = manifests[0].name == 'component.json'
        kind = 'tool' if tool else 'app'
        if (pkg['id' if tool else 'name'] != key or pkg['version'] != version
                or (tool and pkg.get('kind') != 'tool')):
            raise ValueError('Package identity mismatch for ' + key)
        entry = next((dict(c) for c in metadata('catalog.json').get('components', [])
                      if c['id'] == key and c['version'] == version), {})
        artifact = dict(name=asset['name'], url=url(release, asset), size=asset['size'],
                        sha256=asset['digest'].split(':')[1])
        if entry and (entry['kind'] != kind or any(entry['artifact'][k] != artifact[k]
                                                   for k in ('name', 'size', 'sha256'))):
            raise ValueError('Release catalog disagrees with ' + key)
        entry.update(id=key, kind=kind, version=version, artifact=artifact)
        entry.setdefault('uninstallable', True)
        if key == 'awd_diag':
            entry.setdefault('title', 'AWD Diagnostic')
            entry.setdefault('mguHmi', ['ID7'])
        for field in ('title', 'requires', 'mguHmi', 'optional', 'mguProvides', 'mguNeeds'):
            if field in pkg:
                entry.setdefault(field, pkg[field])
        details = metadata('mgu-store.json').get('apps', {}).get(key, {})
        for field in ('title', 'author', 'description', 'icon', 'iconSha256'):
            if field in details:
                entry.setdefault(field, details[field])
        if entry.get('icon'):
            name = unquote(urlsplit(entry['icon']).path.split('/')[-1])
            digest = hashlib.sha256(checked(release, files[name])).hexdigest()
            if entry.get('iconSha256', digest) != digest:
                raise ValueError('Icon mismatch for ' + key)
            entry.update(icon=url(release, files[name]), iconSha256=digest)
        result.append(entry)
    return dict(schema=2, components=result)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, default=Path('dist/store/catalog.json'))
    args = parser.parse_args()
    catalog = build(releases())
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_bytes((json.dumps(catalog, indent=2, sort_keys=True) + '\n').encode())
    for c in catalog['components']:
        print(c['kind'], c['id'], c['version'])
