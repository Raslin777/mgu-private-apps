"""Render the official catalog in the live WebGL tester. Requires Chrome/Chromium."""
import argparse
from pathlib import Path
import hashlib
import json
import os
import secrets
import subprocess
import tempfile
import threading
import time

import pc_tester as pc

# One scene per theme, captured from the simulator without its HTML overlays.
CAPTURE = r"""
  STATE.captureFrames = 4;
  STATE.sceneTime = '17:42';
  STATE.headlights = 'low';
  const canvas = document.getElementById('clusterCanvas');
  const post = async (key, data) => {
    const result = await fetch('/__TOKEN__/' + key, {method:'POST', body:data});
    if (!result.ok) throw Error(key + ' failed');
  };
  const startCar = JSON.stringify(STATE.car);
  for (const {key,theme:t} of ASSETS.gallery) {
    STATE.installedThemes = [t];
    STATE.activeThemeId = t.id;
    STATE.car = Object.assign(JSON.parse(startCar), {
      speed: 64, rpm: 3760, prog:'S', gear:'4', gx:0.28, gy:0.12, steer:-36,
      mode: t.id.includes('track') ? 'SPORT_PLUS' : 'COMFORT',
      fog:0.38, sceneryMetres:2302, boost:0.78, torque:334, roadScroll:0.42
    });
    STATE.bcIdx = 0;
    lastFrameTs = 22414;
    renderFrame(22430);
    if (gl.getError() !== gl.NO_ERROR) throw Error('WebGL error for ' + t.id);
    await post(key + '.png', await new Promise(resolve => canvas.toBlob(resolve)));
    for (const width of [456,960]) {
      const image = document.createElement('canvas');
      image.width = width;
      image.height = Math.round(width * canvas.height / canvas.width);
      const ctx = image.getContext('2d', {alpha:false});
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(canvas,0,0,width,image.height);
      await post(key + '-' + width, ctx.getImageData(0,0,width,image.height).data);
    }
  }
  await post('done','');
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--chrome', default=r'C:\Program Files\Google\Chrome\Application\chrome.exe')
    parser.add_argument('--repo', type=Path, default=pc.DEFAULT_LOCAL_REPO)
    parser.add_argument('--only', nargs='+', metavar='ID', help='Render these themes and keep every other image and index entry')
    args = parser.parse_args()
    assets = pc.export_engine_assets()
    repo = args.repo.resolve()
    catalog = json.loads((repo / 'catalog.json').read_text(encoding='utf-8'))
    entries = {e['id']: e for e in catalog['themes']}
    assets['gallery'] = []
    for theme in assets['bundledThemes']:
        if args.only and theme['id'] not in args.only:
            continue
        entry = entries[theme['id']]
        raw = (repo / entry['file']).read_bytes()
        if hashlib.sha256(raw).hexdigest() != entry['sha256']:
            raise ValueError('Bundle and catalog disagree for ' + theme['id'])
        render = "const t=require(process.argv[1]);console.log(JSON.stringify(t.sanitizeTheme(JSON.parse(require('fs').readFileSync(0,'utf8')))))"
        online = json.loads(subprocess.check_output(['node','-e',render,str(pc.APP_DIR/'themes.js')],input=raw))
        assets['gallery'].append({'key':theme['id'], 'theme':online})
        if any(online[k] != theme[k] for k in ('palette','camera','features','materials')):
            assets['gallery'].append({'key':theme['id'] + '-builtin', 'theme':theme})
    if len(entries) != len(assets['bundledThemes']):
        raise ValueError('The official catalog must match the bundled themes')
    if args.only:
        if not set(args.only) <= set(entries):
            raise ValueError('Unknown theme: ' + ', '.join(set(args.only) - set(entries)))
    token = secrets.token_urlsafe()
    html = pc.SIM_HTML.read_text(encoding='utf-8')
    marker = '  requestAnimationFrame(renderFrame);\n})();'
    assert html.count(marker) == 1
    html = html.replace(marker, CAPTURE.replace('__TOKEN__', token) + '\n})();')
    html = html.replace('new Date()', 'new Date(2026, 6, 1, 17, 42)')
    done = threading.Event()
    handler = pc.make_handler(json.dumps(assets).encode(), {'local_repo': repo})
    results = {}
    keys = [item['key'] for item in assets['gallery']]
    expected = {k + ext for k in keys for ext in ('.png', '-456', '-960')}

    class Capture(handler):
        def do_GET(self):
            if self.path.startswith('/?'):
                return self._send(200, 'text/html; charset=utf-8', html.encode())
            if self.path in ('/api/assets','/api/local-repo','/alpine.js','/pacific.js','/classic.js','/touring.js','/bracket.js','/bracket_drive.js','/etc2.js','/etc2_mips.js','/crystal.js','/crystal_web.js','/crystal_deck.js','/crystal_nav.js','/panel_layout.js','/performance.js') or \
                    self.path.startswith(('/api/crystal/','/api/pack/')):
                return super().do_GET()
            self._send(404, 'text/plain', b'')

        def do_POST(self):
            if self.path == '/api/idrive':
                return super().do_POST()
            key = self.path.split('/')[-1]
            size = int(self.headers.get('Content-Length',0))
            if self.path != '/' + token + '/' + key or key not in expected | {'done'} or not 0 <= size <= 6000000:
                return self._send(400, 'text/plain', b'')
            data = self.rfile.read(size)
            if key != 'done':
                results[key] = data
            self._send(200, 'text/plain', b'ok')
            if key == 'done':
                done.set()

    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        server = pc.ThreadingHTTPServer(('127.0.0.1', 0), Capture)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        url = 'http://127.0.0.1:%d/?auto=0&canvasOnly=1' % server.server_port
        cmd = [args.chrome, '--headless=new', '--no-first-run', '--disable-background-networking',
               '--use-gl=angle', '--use-angle=' + ('d3d11' if os.name == 'nt' else 'swiftshader'),
               '--enable-unsafe-swiftshader', '--user-data-dir=' + tmp, url]
        browser = subprocess.Popen(cmd, stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        try:
            if not done.wait(90) or set(results) != expected:
                raise RuntimeError('Capture incomplete: ' + str(expected - set(results)))
        finally:
            server.shutdown()
            server.server_close()
            browser.terminate()
            browser.wait(10)
            time.sleep(1)
    dest = pc.APP_DIR / 'previews'
    dest.mkdir(exist_ok=True)
    (repo / 'previews').mkdir(exist_ok=True)
    index = json.loads((dest / 'index.json').read_text(encoding='utf-8')) if args.only else {}
    for key in keys:
        png = results[key + '.png']
        if not png.startswith(b'\x89PNG') or not pc.SAFE_ID_RE.fullmatch(key):
            raise ValueError(key)
        if key.endswith('-builtin') and png == results[key[:-8]+'.png']:
            index[key[:-8]]['builtin'] = key[:-8]
            continue
        if key in entries:
            e = entries[key]
            (repo / 'previews' / (key + '.png')).write_bytes(png)
            index[key] = {'version':e['version'], 'sha256':e['sha256'],
                          'previewSha256':hashlib.sha256(png).hexdigest(),
                          'builtin':key+'-builtin' if key+'-builtin' in keys else key}
        for w, h in [(456,153),(960,323)]:
            name = key + '-' + str(w)
            data = results[name]
            if len(data) != w*h*4 or len(set(data)) < 64:
                raise ValueError('Invalid render ' + name)
            subprocess.run(['node',str(pc.ROOT/'tools'/'pack_preview.js'),str(w),str(h),str(dest/(name+'.wad'))],input=data,check=True)
        print(key, len(png))
    (dest / 'index.json').write_bytes((json.dumps(index,indent=2)+'\n').encode())


if __name__ == '__main__':
    main()
