"""Build Cluster 3D with the pinned MIT app kit, without BMW's SDK."""
from pathlib import Path
import argparse
import json
import shutil
import subprocess
import sys
import tarfile

ROOT = Path(__file__).resolve().parents[1]
APP = 'cluster_3d'
REVISION = '2c6cfdfaa6902f1b469c3784508fadae12b577eb'


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--kit', type=Path, default=ROOT / '.cache' / 'idrive-kit')
    args = parser.parse_args()
    kit = args.kit.resolve()
    if not kit.exists():
        local = [ROOT.parent / name / '.cache' / 'idrive-kit'
                 for name in ('Adaptive-Check', 'HUD-Blindspot', 'Road-Sight', 'Camera-Cluster', 'Button-Tester', 'Ai-Coder')]
        origin = next((str(p) for p in local if p.exists()), 'https://github.com/cauliflowermossgrape/idrive7-apps.git')
        kit.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(['git', 'clone', '--no-checkout', origin, str(kit)], check=True)
        subprocess.run(['git', '-C', str(kit), 'checkout', '--detach', REVISION], check=True)
    revision = subprocess.check_output(['git', '-C', str(kit), 'rev-parse', 'HEAD'], text=True).strip()
    if revision != REVISION:
        raise SystemExit('Unexpected app kit revision: ' + revision)

    for target in (kit / 'apps' / APP, kit / 'dist' / APP):
        if target.is_symlink() or not target.resolve().is_relative_to(kit):
            raise SystemExit('Build cleanup would leave the kit: ' + str(target))
        shutil.rmtree(target, ignore_errors=True)
    # Install the previews directly below. The kit would otherwise also
    # archive the entire directory as an unused previews.pack.
    shutil.copytree(ROOT / 'apps' / APP, kit / 'apps' / APP, ignore=shutil.ignore_patterns('previews'))

    sys.path.insert(0, str(kit / 'kit' / 'tools'))
    source = (kit / 'kit' / 'tools' / 'build.py').read_text(encoding='utf-8')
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
    module = {'__file__': str(kit / 'kit' / 'tools' / 'build.py'), '__name__': 'cluster_3d_builder'}
    exec(compile(source, module['__file__'], 'exec'), module)
    module['build'](APP)

    stage = kit / 'dist' / APP / 'source'
    # Pixel uploads in the pinned client only implement the upstream dialect.
    # Adapt the staged copy to mgu-render/1, keeping its touch routing intact.
    renderer = stage / 'javascript/kit/renderd.js'
    code = renderer.read_text(encoding='utf-8')
    for before, after in (
        ("        if (this.native) { if (!this.imgWarned) { this.imgWarned = true; this.log.warn('renderd: pixel images need the upstream dialect'); } return; }",
         "        // Native picture message 10 accepts opaque RGBA up to 1024 per side."),
        ("b.writeUInt32LE(M.IMAGE, 0);", "b.writeUInt32LE(this.native ? 10 : M.IMAGE, 0);"),
        ("return this._write(msg(M.FRAME, words(r.words())));",
         "const data = this.native && r.images && r.images.size ? require('../preview_wire')(r.words(), rec.OP) : r.words();\n"
         "        return this._write(msg(M.FRAME, words(data)));"),
    ):
        if code.count(before) != 1:
            raise SystemExit('Pinned iDrive picture transport changed')
        code = code.replace(before, after)
    renderer.write_text(code, encoding='utf-8', newline='\n')
    # The pinned kit only delivers vertical deltas. Give the gallery the
    # complete gesture so dragging over Apply or Delete cannot fire a tap.
    display = stage / 'javascript/kit/display.js'
    code = display.read_text(encoding='utf-8')
    hook = '    _touch(phase, x, y) {'
    if code.count(hook) != 1:
        raise SystemExit('Pinned iDrive touch handler changed')
    code = code.replace(hook, hook + """
        if (this.sheet && this.sheet.listTouch && this.own() && this.sheet.listTouch(this, phase, x, y)) return;
        if (this.onPageTouch && !this.sheet && this.onPageTouch(phase, x, y)) return;""", 1)
    display.write_text(code, encoding='utf-8', newline='\n')
    # Extend only the staged settings list. Other sheets and the native
    # BMW settings fallback keep their existing input handlers.
    sheet = stage / 'javascript/kit/sheet.js'
    code = sheet.read_text(encoding='utf-8')
    start = code.index('function listSheet(')
    end = code.index('function cardSheet(', start)
    section = code[start:end]
    if section.count('    return sh;') != 1:
        raise SystemExit('Pinned iDrive settings list changed')
    section = section.replace('    return sh;', """    return require('../settings_navigation')(sh, list.scroll, pill, TOP + 74, BOTTOM, ROW_H, GAP);""")
    sheet.write_text(code[:start] + section + code[end:], encoding='utf-8', newline='\n')
    images = ROOT / 'apps' / APP / 'previews'
    target = stage / 'javascript/previews'
    target.mkdir()
    index = json.loads((images / 'index.json').read_text(encoding='utf-8'))
    shutil.copy2(images / 'index.json', target)
    for name in set(index) | {entry['builtin'] for entry in index.values()}:
        for width in (456, 960):
            shutil.copy2(images / f'{name}-{width}.wad', target)
    # Ensure binary SDF font & studio RGBA texture assets (.wad) are copied into stage/javascript
    wads = ['font_sans.wad', 'font_m5.wad', 'vision_mat.wad', 'vision_emblem.wad']
    wads += sorted(p.name for p in (ROOT / 'apps' / APP).iterdir()
                   if p.suffix == '.wad' and p.name.startswith(('pacific_', 'crystal_', 'classic_', 'font_b', 'font_c')))
    for wad_name in wads:
        wad_src = ROOT / 'apps' / APP / wad_name
        wad_dst = stage / 'javascript' / wad_name
        if wad_src.exists() and not wad_dst.exists():
            shutil.copy2(wad_src, wad_dst)

    spec = json.loads((ROOT / 'apps' / APP / 'app.json').read_text(encoding='utf-8'))
    cars = next(setting for setting in spec['settings'] if setting['key'] == 'alpineVehicle')
    for key, _ in cars['options']:
        name = f'vehicle_{key}.wad'
        shutil.copy2(ROOT / 'apps' / APP / name, stage / 'javascript' / name)

    package_file = stage / 'package.json'
    package = json.loads(package_file.read_text(encoding='utf-8'))
    package['mguHmi'] = ['ID7']
    package['license'] = spec['license']
    package['mguInternet'] = spec['mguInternet']
    if package['mguInternet'] is not True or package.get('mguAppStartType') != 'autostart':
        raise SystemExit('Cluster 3D needs an autostart package with mgu-uplink access')
    package_file.write_text(json.dumps(package, indent=2) + '\n', encoding='utf-8')

    tables = stage / 'javascript' / 'kit' / 'locales'
    if tables.is_symlink() or not tables.resolve().is_relative_to(stage.resolve()):
        raise SystemExit('Unexpected locales path: ' + str(tables))
    shutil.rmtree(tables, ignore_errors=True)

    shutil.copy2(ROOT / 'NOTICE.md', stage / 'NOTICE.md')
    shutil.copy2(ROOT / 'LICENSE', stage / 'LICENSE')
    shutil.copytree(ROOT / 'LICENSES', stage / 'LICENSES')

    for p in (stage / 'javascript').glob('*.js'):
        subprocess.run(['node', '--check', str(p)], check=True)
    if (stage / 'node_modules' / 'oap-sdk').exists():
        raise SystemExit('BMW SDK must not be bundled')

    output = ROOT / 'dist'
    output.mkdir(exist_ok=True)
    asset = output / (APP + '@' + package['version'] + '.tgz')
    with tarfile.open(asset, 'w:gz') as archive:
        archive.add(stage, arcname='package')
    print('Built SDK-free MGU package: ' + str(asset) + ' (' + str(asset.stat().st_size) + ' bytes)')


if __name__ == '__main__':
    main()
