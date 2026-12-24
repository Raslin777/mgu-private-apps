"""Cut the simulated drive's roads out of OpenStreetMap answers.

    python tools/crystal_deck_nav/make_demo.py ROUTE.json ANSWER.json [ANSWER.json ...]

ROUTE.json holds {"start": metres, "route": [[lon, lat], ...]}. Each ANSWER is what an
Overpass server sends for nav_osm.js's question. Writes apps/cluster_3d/crystal_nav_demo.wad.
Map data (c) OpenStreetMap contributors, Open Database Licence.
"""
import json
import math
from pathlib import Path
import sys
import zlib

APP = Path(__file__).resolve().parents[2] / 'apps' / 'cluster_3d'
ROADS = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street',
         'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link']
WITHIN = 2100  # metres beside the drive

route = json.loads(Path(sys.argv[1]).read_text())
lon0, lat0 = route['route'][0]
k = math.cos(math.radians(lat0))
flat = lambda p: ((p[0] - lon0) * 111320 * k, (p[1] - lat0) * 110540)
line = [flat(p) for p in route['route']][::4]
near = lambda p: min(math.dist(p, q) for q in line) < WITHIN
ways = {}
for name in sys.argv[2:]:
    for e in json.loads(Path(name).read_text(encoding='utf-8'))['elements']:
        t = e.get('tags', {})
        if e['type'] != 'way' or t.get('highway') not in ROADS or e['id'] in ways:
            continue
        pts = [[round(g['lon'], 5), round(g['lat'], 5)] for g in e['geometry']]
        if not any(near(flat(p)) for p in pts):
            continue
        lanes = t.get('lanes', '')
        ways[e['id']] = {'id': len(ways) + 1, 'rank': ROADS.index(t['highway']), 'lanes': int(lanes) if lanes.isdigit() and int(lanes) < 13 else 0, 'pts': pts}
data = {'note': 'Map data (c) OpenStreetMap contributors, ODbL 1.0', 'start': route['start'], 'route': route['route'], 'ways': list(ways.values())}
packed = zlib.compress(json.dumps(data, separators=(',', ':')).encode(), 9)
(APP / 'crystal_nav_demo.wad').write_bytes(packed)
print(len(ways), 'roads,', len(packed), 'bytes')
