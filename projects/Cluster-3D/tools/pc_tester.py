"""Interactive PC 3D Cluster & iDrive App Tester for Cluster 3D.

Serves a real-time 60 FPS WebGL 3D instrument cluster (running the EXACT same mesh_builder.js,
shaders_3d.js, and font_sans.wad SDF atlas as the BMW MGU) alongside a live interactive
1600x520 iDrive central screen (running the EXACT page.js draw/hit logic) and live
local folder + GitHub 3D Theme Repo browser!

Usage:
    python tools/pc_tester.py
    python tools/pc_tester.py --port 8765 --themes-repo ../Cluster-3D-Themes --no-open
"""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import urllib.request
import webbrowser
import zlib

ROOT = Path(__file__).resolve().parents[1]
APP_DIR = ROOT / 'apps' / 'cluster_3d'
SIM_HTML = ROOT / 'tools' / 'simulator.html'
DEFAULT_LOCAL_REPO = ROOT.parent / 'Cluster-3D-Themes'
SAFE_ID_RE = re.compile(r'^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$')


def export_engine_assets(alpine='g12', pacific='g12', paint='original'):
    """Call Node once to export exact 3D geometries, GLSL shaders, font atlases, and bundled themes."""
    js = r"""
const fs = require('fs');
const path = require('path');
const appDir = process.argv[1];
const garage = require(path.join(appDir, 'garage'));
const alpine = garage.select(process.argv[2]), pacific = garage.select(process.argv[3], true);
const paint = require(path.join(appDir, 'paint')).finish(process.argv[4]);
const SHADERS = Object.assign({}, require(path.join(appDir, 'shaders_3d')), require(path.join(appDir, 'alpine_gl')), require(path.join(appDir, 'crystal_gl')), require(path.join(appDir, 'crystal_deck_gl')), require(path.join(appDir, 'crystal_nav_gl')), require(path.join(appDir, 'classic_gl')), require(path.join(appDir, 'pacific_gl')), require(path.join(appDir, 'touring_gl')), require(path.join(appDir, 'bracket_gl')));
const CrystalDeck = require(path.join(appDir, 'crystal_deck'));
const deckType = require(path.join(appDir, 'crystal_deck_type'));
const b64 = (name) => require(path.join(appDir, 'packed'))(name).toString('base64');
const classic = (name) => b64(name + '.wad');
const { buildAllGeometries, buildM5Geometries, buildVisionGeometries, buildHyperionGeometries } = require(path.join(appDir, 'mesh_builder'));
const { CAMERAS, BC_PAGES, VISION_MODES } = require(path.join(appDir, 'engine_3d'));
const { BUNDLED_THEMES } = require(path.join(appDir, 'themes'));
const fontMetrics = require(path.join(appDir, 'font_sans'));
const fontPixels = require(path.join(appDir, 'packed'))('font_sans.wad');
const fontM5Metrics = require(path.join(appDir, 'font_m5'));
const fontM5Pixels = require(path.join(appDir, 'packed'))('font_m5.wad');
const visionMatPixels = fs.readFileSync(path.join(appDir, 'vision_mat.wad'));
const visionEmblemPixels = require(path.join(appDir, 'packed'))('vision_emblem.wad');

function pack(b) {
  const out = {};
  Object.keys(b.parts).forEach((k) => {
    const g = b.parts[k];
    out[k] = {
      positions: Array.from(g.positions),
      normals: g.normals ? Array.from(g.normals) : null,
      texcoords: g.texcoords ? Array.from(g.texcoords) : null,
      colors: g.colors ? Array.from(g.colors) : null,
      indices: Array.from(g.indices),
    };
  });
  return { parts: out, stats: b.stats };
}
const {canopyFrame, canopyRpm, canopyLabels} = buildHyperionGeometries(fontM5Metrics, true).parts;
process.stdout.write(JSON.stringify({
  shaders: SHADERS,
  cameras: CAMERAS,
  bcPages: BC_PAGES,
  visionModes: VISION_MODES,
  bundledThemes: BUNDLED_THEMES,
  fontMetrics: fontMetrics,
  fontW: fontMetrics.cols * fontMetrics.cellW,
  fontH: fontMetrics.rows * fontMetrics.cellH,
  fontB64: fontPixels.toString('base64'),
  fontCrystalMetrics: require(path.join(appDir, 'font_crystal')),
  crystalStats: require(path.join(appDir, 'crystal_native')).stats(),
  fontM5Metrics: fontM5Metrics,
  fontM5W: fontM5Metrics.cols * fontM5Metrics.cellW,
  fontM5H: fontM5Metrics.rows * fontM5Metrics.cellH,
  fontM5B64: fontM5Pixels.toString('base64'),
  visionMatB64: visionMatPixels.toString('base64'),
  visionEmblemB64: visionEmblemPixels.toString('base64'),
  geoMph: pack(buildAllGeometries(fontMetrics, { speedMax: 200 })),
  geoKmh: pack(buildAllGeometries(fontMetrics, { speedMax: 300 })),
  geoM5HubMph: pack(buildM5Geometries(fontM5Metrics, { speedMax: 200, hasHub: true, symmetricBars: false })),
  geoM5HubKmh: pack(buildM5Geometries(fontM5Metrics, { speedMax: 300, hasHub: true, symmetricBars: false })),
  geoM5FloatRightMph: pack(buildM5Geometries(fontM5Metrics, { speedMax: 200, hasHub: false, symmetricBars: false })),
  geoM5FloatRightKmh: pack(buildM5Geometries(fontM5Metrics, { speedMax: 300, hasHub: false, symmetricBars: false })),
  geoM5FloatSymMph: pack(buildM5Geometries(fontM5Metrics, { speedMax: 200, hasHub: false, symmetricBars: true })),
  geoM5FloatSymKmh: pack(buildM5Geometries(fontM5Metrics, { speedMax: 300, hasHub: false, symmetricBars: true })),
  geoVisionMph: pack(buildVisionGeometries(fontM5Metrics, { speedMax: 200 })),
  geoVisionKmh: pack(buildVisionGeometries(fontM5Metrics, { speedMax: 300 })),
  fontJostMetrics: require(path.join(appDir, 'font_jost')),
  geoTouring: pack(require(path.join(appDir, 'touring')).buildMesh()),
  fontBracketMetrics: require(path.join(appDir, 'font_bracket')),
  fontBracketB64: b64('font_bracket.wad'),
  driveModelsB64: b64('drive_models.wad'),
  bracketLayers: require(path.join(appDir, 'bracket_native')).layerCount(646),
  fontClassicMetrics: require(path.join(appDir, 'font_classic')),
  fontClassicB64: classic('font_classic'),
  classicPlates: {
    mph: { day: classic('classic_mph_day'), lit: classic('classic_mph_lit') },
    kmh: { day: classic('classic_kmh_day'), lit: classic('classic_kmh_lit') },
  },
  pacific, paint,
  geoAlpine: pack(require(path.join(appDir, 'alpine_mesh')).buildAlpine(fontMetrics, alpine)),
  geoPacific: pack(require(path.join(appDir, 'pacific_mesh')).buildPacific(fontMetrics, pacific)),
  pacificTextures: (() => {
    const scene = require(path.join(appDir, 'pacific'));
    const assets = (pacific === 'm6' ? scene : scene.garage).assets;
    return Object.keys(assets).reduce((out, key) => {
      out[key] = require(path.join(appDir, 'packed'))(assets[key].file).toString('base64');
      return out;
    }, {});
  })(),
  geoHyperion: pack(buildHyperionGeometries(fontM5Metrics)),
  geoDeckMph: pack(CrystalDeck.labels(fontMetrics, deckType, false)),
  geoDeckKmh: pack(CrystalDeck.labels(fontMetrics, deckType, true)),
  deckType: deckType,
  navB64: {glass: b64('crystal_nav_glass.wad'), clear: b64('crystal_nav_clear.wad')},
  navDemo: JSON.parse(require(path.join(appDir, 'packed'))('crystal_nav_demo.wad').toString('utf8')),
  navParts: require(path.join(appDir, 'crystal_nav_native')).AREAS,
  navLayers: require(path.join(appDir, 'crystal_nav_native')).LAYERS,
  deckB64: {type: b64('crystal_deck_type.wad'), plate: b64('crystal_deck_plate.wad'), lights: b64('crystal_deck_lights.wad'), tiles: b64('crystal_deck_tiles.wad')},
  canopy: pack({parts: {canopyFrame, canopyRpm, canopyLabels}}).parts,
}));
"""
    raw = subprocess.check_output(['node', '-e', js, str(APP_DIR), alpine, pacific, paint], text=True)
    return json.loads(raw)


def read_pack(repo_dir: Path, theme_id: str, name: str):
    """One picture of a downloadable theme in the local repo, as stored. None if it is not there."""
    try:
        theme = json.loads((repo_dir / 'packs' / (theme_id + '.json')).read_text(encoding='utf-8'))
        asset = next(a for a in theme['assets'] if a['name'] == name)
        file = (repo_dir / asset['file']).resolve()
        if not file.is_relative_to((repo_dir / 'packs').resolve()):
            return None
        data = file.read_bytes()
        return data if hashlib.sha256(data).hexdigest() == asset['sha256'] else None
    except (OSError, ValueError, KeyError, StopIteration, TypeError):
        return None


def render_idrive_ops(state_payload):
    """Run the EXACT apps/cluster_3d/page.js drawPage() in Node and return canvas draw ops + hit boxes."""
    js = r"""
const path = require('path');
const page = require(path.join(process.argv[1], 'page'));
const st = JSON.parse(require('fs').readFileSync(0, 'utf8'));
const ops = [];
const cv = {
  clear: (c) => ops.push(['clear', c]),
  rrect: (x, y, w, h, r, c) => ops.push(['rrect', x, y, w, h, r, c]),
  picture: (key, slot, x, y, w, h) => ops.push(['picture', key, x, y, w, h]),
  text: (s, x, y, sz, c, align, weight) => ops.push(['text', s, x, y, sz, c, align || 'left', weight || 'normal']),
};
const res = page.drawPage(cv, st) || { hits: [] };
process.stdout.write(JSON.stringify({ w: page.W, h: page.H, ops: ops, hits: res.hits }));
"""
    # The installed and remote catalogs together can exceed Windows' command-line limit.
    raw = subprocess.check_output(['node', '-e', js, str(APP_DIR)],
                                  input=json.dumps(state_payload), encoding='utf-8')
    return json.loads(raw)


def load_local_repo(repo_dir: Path):
    """Load themes from a local folder (supports catalog.json + themes/*.json OR loose *.json themes)."""
    if not repo_dir or not repo_dir.exists() or not repo_dir.is_dir():
        return {
            'repo': 'local/' + (repo_dir.name if repo_dir else 'unknown'),
            'localPath': str(repo_dir) if repo_dir else '',
            'state': 'error',
            'error': 'Folder not found',
            'themes': [],
        }
    repo_dir = repo_dir.resolve()
    cat_file = repo_dir / 'catalog.json'
    themes = []
    repo_title = repo_dir.name

    if cat_file.exists():
        try:
            cat = json.loads(cat_file.read_text(encoding='utf-8'))
            repo_title = cat.get('name', repo_dir.name)
            for entry in cat.get('themes', []) + cat.get('packs', []):
                tf = repo_dir / entry['file']
                if tf.exists():
                    data = json.loads(tf.read_text(encoding='utf-8'))
                    if data.get('schema') == 'cluster3d-theme-v1':
                        themes.append({'entry': entry, 'theme': data})
        except Exception as e:
            return {
                'repo': 'local/' + repo_dir.name,
                'localPath': str(repo_dir),
                'state': 'error',
                'error': 'Bad catalog.json: ' + str(e)[:60],
                'themes': [],
            }

    # Also scan themes/*.json or root *.json so newly dropped/edited files appear immediately
    seen_ids = {it['theme']['id'] for it in themes}
    scan_dirs = [repo_dir / 'themes', repo_dir]
    for sdir in scan_dirs:
        if not sdir.exists() or not sdir.is_dir():
            continue
        for p in sorted(sdir.glob('*.json')):
            if p.name == 'catalog.json':
                continue
            try:
                raw = p.read_bytes()
                data = json.loads(raw.decode('utf-8'))
                if data.get('schema') != 'cluster3d-theme-v1' or not data.get('id'):
                    continue
                if data['id'] in seen_ids:
                    continue
                seen_ids.add(data['id'])
                rel = p.relative_to(repo_dir).as_posix()
                entry = {
                    'id': data['id'],
                    'name': data.get('name', data['id']),
                    'author': data.get('author', 'Local'),
                    'version': data.get('version', '1.0.0'),
                    'description': data.get('description', ''),
                    'file': rel,
                    'bytes': len(raw),
                    'sha256': hashlib.sha256(raw).hexdigest(),
                }
                themes.append({'entry': entry, 'theme': data})
            except Exception:
                continue

    return {
        'repo': 'local/' + repo_dir.name,
        'localPath': str(repo_dir),
        'name': repo_title,
        'official': True,
        'state': 'ok',
        'count': len(themes),
        'themes': themes,
    }


def save_theme_to_local_repo(repo_dir: Path, theme_obj: dict):
    """Save a cluster3d-theme-v1 JSON into <repo_dir>/themes/<id>.json and rebuild catalog.json."""
    if not repo_dir or not repo_dir.exists() or not repo_dir.is_dir():
        raise ValueError('Active local folder does not exist')
    if not isinstance(theme_obj, dict) or theme_obj.get('schema') != 'cluster3d-theme-v1':
        raise ValueError('Theme JSON must have schema "cluster3d-theme-v1"')
    tid = str(theme_obj.get('id', '')).strip()
    if not SAFE_ID_RE.match(tid):
        raise ValueError('Invalid theme id: ' + tid)

    # Strip internal runtime keys before saving
    clean = {k: v for k, v in theme_obj.items() if not str(k).startswith('_')}
    themes_dir = repo_dir / 'themes'
    themes_dir.mkdir(parents=True, exist_ok=True)
    target = themes_dir / (tid + '.json')
    target.write_bytes((json.dumps(clean, indent=2) + '\n').encode('utf-8'))

    # Rebuild catalog.json with fresh SHA-256 hashes
    entries = []
    for p in sorted(themes_dir.glob('*.json')):
        raw = p.read_bytes()
        data = json.loads(raw.decode('utf-8'))
        if data.get('schema') != 'cluster3d-theme-v1':
            continue
        entries.append({
            'id': data['id'],
            'name': data.get('name', data['id']),
            'author': data.get('author', 'Community'),
            'version': data.get('version', '1.0.0'),
            'description': data.get('description', ''),
            'file': 'themes/' + p.name,
            'bytes': len(raw),
            'sha256': hashlib.sha256(raw).hexdigest(),
        })
    cat_file = repo_dir / 'catalog.json'
    existing_name = 'Cluster 3D Local Themes'
    existing_desc = '3D instrument cluster themes for BMW iDrive 7 Cluster 3D.'
    if cat_file.exists():
        try:
            old = json.loads(cat_file.read_text(encoding='utf-8'))
            existing_name = old.get('name', existing_name)
            existing_desc = old.get('description', existing_desc)
        except Exception:
            pass
    catalog = {
        'schema': 'cluster3d-catalog-v1',
        'name': existing_name,
        'description': existing_desc,
        'themes': entries,
    }
    cat_file.write_bytes((json.dumps(catalog, indent=2) + '\n').encode('utf-8'))
    return {'savedPath': str(target), 'repoData': load_local_repo(repo_dir)}


def pick_folder_dialog(initial_dir: Path):
    """Open a native OS folder picker dialog using stdlib tkinter (run in subprocess for thread safety)."""
    script = (
        "import tkinter as tk; from tkinter import filedialog; import sys; "
        "r = tk.Tk(); r.withdraw(); r.attributes('-topmost', True); "
        "p = filedialog.askdirectory(initialdir=sys.argv[1], title='Select Cluster 3D Theme Repo Folder'); "
        "print(p or '')"
    )
    init_str = str(initial_dir) if initial_dir and initial_dir.exists() else str(ROOT.parent)
    out = subprocess.check_output([sys.executable, '-c', script, init_str], text=True).strip()
    return out


def open_in_file_manager(folder: Path):
    """Open the local theme repo folder in Windows Explorer / macOS Finder / Linux file manager."""
    if not folder or not folder.exists():
        raise ValueError('Folder does not exist: ' + str(folder))
    if os.name == 'nt':
        os.startfile(str(folder))
    elif sys.platform == 'darwin':
        subprocess.Popen(['open', str(folder)])
    else:
        subprocess.Popen(['xdg-open', str(folder)])


def fetch_github_repo(slug: str):
    """Fetch a public GitHub repo's catalog.json & themes from raw.githubusercontent.com."""
    slug = slug.strip().replace('https://github.com/', '').replace('http://github.com/', '').rstrip('/')
    if slug.endswith('.git'):
        slug = slug[:-4]
    parts = slug.split('/')
    if len(parts) != 2 or not parts[0] or not parts[1]:
        return {'repo': slug, 'state': 'error', 'error': 'Use owner/repo format', 'themes': []}
    base = f'https://raw.githubusercontent.com/{slug}/HEAD/'
    try:
        req = urllib.request.Request(base + 'catalog.json', headers={'User-Agent': 'cluster_3d_pc_tester/0.2.0'})
        with urllib.request.urlopen(req, timeout=10) as r:
            cat = json.loads(r.read().decode('utf-8'))
        if cat.get('schema') != 'cluster3d-catalog-v1' or not isinstance(cat.get('themes'), list):
            return {'repo': slug, 'state': 'error', 'error': 'Not a cluster3d-catalog-v1 repo', 'themes': []}
        loaded = []
        for entry in cat['themes'] + (cat.get('packs') or []):
            rel = str(entry.get('file', '')).lstrip('/')
            if '..' in rel or not rel:
                continue
            treq = urllib.request.Request(base + rel, headers={'User-Agent': 'cluster_3d_pc_tester/0.2.0'})
            with urllib.request.urlopen(treq, timeout=10) as tr:
                raw = tr.read()
            if entry.get('sha256'):
                actual = hashlib.sha256(raw).hexdigest()
                if actual.lower() != str(entry['sha256']).lower():
                    continue
            loaded.append({'entry': entry, 'theme': json.loads(raw.decode('utf-8'))})
        return {
            'repo': slug,
            'name': cat.get('name', slug),
            'official': False,
            'state': 'ok',
            'count': len(loaded),
            'themes': loaded,
        }
    except Exception as e:
        return {'repo': slug, 'state': 'error', 'error': str(e)[:80], 'themes': []}


def make_handler(assets_json: bytes, state_box: dict):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            pass

        def _send(self, code, content_type, body_bytes):
            self.send_response(code)
            self.send_header('Content-Type', content_type)
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(body_bytes)))
            self.end_headers()
            self.wfile.write(body_bytes)

        def _send_json(self, code, obj):
            self._send(code, 'application/json', json.dumps(obj).encode('utf-8'))

        def do_GET(self):
            p = urlparse(self.path).path
            if p == '/' or p == '/index.html':
                self._send(200, 'text/html; charset=utf-8', SIM_HTML.read_bytes())
            elif p == '/crystal_web.js':
                self._send(200, 'application/javascript; charset=utf-8', SIM_HTML.with_name('crystal_web.js').read_bytes())
            elif re.fullmatch(r'/api/crystal/(font_crystal|crystal_[a-z_]+)', p):
                file = APP_DIR / (p.rsplit('/', 1)[1] + '.wad')
                if not file.is_file():
                    return self._send(404, 'text/plain', b'Missing layer')
                self._send(200, 'application/octet-stream', zlib.decompress(file.read_bytes()))
            elif p in ('/alpine.js', '/pacific.js', '/crystal.js', '/crystal_deck.js', '/crystal_nav.js', '/classic.js', '/touring.js', '/bracket.js', '/bracket_drive.js', '/performance.js', '/panel_layout.js'):
                self._send(200, 'application/javascript; charset=utf-8', (APP_DIR / p[1:]).read_bytes())
            elif p in ('/etc2.js', '/etc2_mips.js'):
                self._send(200, 'application/javascript; charset=utf-8', (ROOT / 'tools' / p[1:]).read_bytes())
            elif p == '/api/assets':
                self._send(200, 'application/json', assets_json)
            elif re.fullmatch(r'/api/pack/[a-zA-Z0-9_-]+/[a-z_]+', p):
                _, _, _, theme_id, name = p.split('/')
                data = read_pack(state_box['local_repo'], theme_id, name)
                if data is None:
                    return self._send(404, 'text/plain', b'Not in the local theme repo')
                data = zlib.decompress(data)
                if name == 'touring_kmh':  # stored as the difference from mph
                    whole = zlib.decompress(read_pack(state_box['local_repo'], theme_id, 'touring_mph'))
                    data = (int.from_bytes(data, 'big') ^ int.from_bytes(whole, 'big')).to_bytes(len(data), 'big')
                self._send(200, 'application/octet-stream', data)
            elif re.fullmatch(r'/api/preview/[a-zA-Z0-9_-]+-(456|960)', p):
                key, width = p.rsplit('/', 1)[1].rsplit('-', 1)
                file = APP_DIR / 'previews' / (key + '-' + width + '.wad')
                packed = file.read_bytes() if file.is_file() else read_pack(state_box['local_repo'], key[5:], 'preview_' + width) if key.startswith('pack-') else None
                if packed is None:
                    return self._send(404, 'text/plain', b'Missing preview')
                large = p.endswith('960')
                show = "process.stdout.write(require(process.argv[1]).unpack(require('fs').readFileSync(0),+process.argv[2],+process.argv[3]))"
                self._send(200, 'application/octet-stream', subprocess.check_output(['node', '-e', show, str(APP_DIR / 'theme_gallery')] + (['960', '323'] if large else ['456', '153']), input=packed))
            elif p == '/api/local-repo':
                self._send_json(200, load_local_repo(state_box['local_repo']))
            else:
                self._send(404, 'text/plain', b'Not found')

        def do_POST(self):
            p = urlparse(self.path).path
            length = int(self.headers.get('Content-Length', '0'))
            body = self.rfile.read(length) if length > 0 else b'{}'
            payload = json.loads(body.decode('utf-8'))
            if p == '/api/idrive':
                self._send_json(200, render_idrive_ops(payload))
            elif p == '/api/fetch-repo':
                self._send_json(200, fetch_github_repo(payload.get('repo', '')))
            elif p == '/api/open-local-repo':
                raw_path = str(payload.get('path', '')).strip()
                if not raw_path:
                    return self._send_json(400, {'ok': False, 'error': 'Path is required'})
                folder = Path(raw_path).expanduser().resolve()
                if not folder.exists() or not folder.is_dir():
                    return self._send_json(400, {'ok': False, 'error': 'Folder not found: ' + str(folder)})
                state_box['local_repo'] = folder
                self._send_json(200, {'ok': True, 'repoData': load_local_repo(folder)})
            elif p == '/api/browse-folder':
                try:
                    chosen = pick_folder_dialog(state_box['local_repo'])
                    if not chosen:
                        return self._send_json(200, {'ok': False, 'cancelled': True})
                    folder = Path(chosen).resolve()
                    state_box['local_repo'] = folder
                    self._send_json(200, {'ok': True, 'path': str(folder), 'repoData': load_local_repo(folder)})
                except Exception as e:
                    self._send_json(500, {'ok': False, 'error': str(e)})
            elif p == '/api/open-explorer':
                try:
                    raw_path = str(payload.get('path', '')).strip()
                    folder = Path(raw_path).expanduser().resolve() if raw_path else state_box['local_repo']
                    open_in_file_manager(folder)
                    self._send_json(200, {'ok': True, 'path': str(folder)})
                except Exception as e:
                    self._send_json(400, {'ok': False, 'error': str(e)})
            elif p == '/api/save-theme':
                try:
                    res = save_theme_to_local_repo(state_box['local_repo'], payload.get('theme'))
                    self._send_json(200, {'ok': True, 'savedPath': res['savedPath'], 'repoData': res['repoData']})
                except Exception as e:
                    self._send_json(400, {'ok': False, 'error': str(e)})
            else:
                self._send(404, 'text/plain', b'Not found')

    return Handler


def main():
    parser = argparse.ArgumentParser(description='Cluster 3D PC Interactive Simulator & App Tester')
    parser.add_argument('--port', type=int, default=8765)
    parser.add_argument('--themes-repo', type=Path, default=DEFAULT_LOCAL_REPO)
    parser.add_argument('--no-open', action='store_true')
    spec = json.loads((APP_DIR / 'app.json').read_text(encoding='utf-8'))
    choices = {s['key']: [item[0] for item in s.get('options', [])] for s in spec['settings']}
    parser.add_argument('--alpine-vehicle', choices=choices['alpineVehicle'], default='g12')
    parser.add_argument('--pacific-vehicle', choices=choices['pacificVehicle'], default='g12')
    parser.add_argument('--paint', choices=choices['alpinePaint'], default='original')
    args = parser.parse_args()

    print('Loading exact Cluster 3D meshes, GLSL shaders, and SDF font atlas...')
    assets = export_engine_assets(args.alpine_vehicle, args.pacific_vehicle, args.paint)
    assets_json = json.dumps(assets).encode('utf-8')
    state_box = {'local_repo': args.themes_repo.resolve()}
    print(f'Ready! Local themes repo: {state_box["local_repo"]}')

    server = ThreadingHTTPServer(('127.0.0.1', args.port), make_handler(assets_json, state_box))
    url = f'http://127.0.0.1:{args.port}/'
    print(f'Cluster 3D PC Tester running at {url}  (Ctrl+C to stop)')
    if not args.no_open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nStopped.')


if __name__ == '__main__':
    main()
