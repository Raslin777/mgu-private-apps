"""Regenerate apps/road_sight/services.js and the signals block of app.json from the owner's interface catalog.

Only interface, event and field NAMES are written (they are needed to subscribe). No type definitions are copied.
Usage: python tools/gen_services.py <catalog.json>   (or set ROAD_SIGHT_CATALOG)
"""
from pathlib import Path
import json
import os
import sys

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / 'apps' / 'road_sight'
SOURCE = sys.argv[1] if len(sys.argv) > 1 else os.environ.get('ROAD_SIGHT_CATALOG')
if not SOURCE:
    raise SystemExit('Give the path of your own interface catalog (argument or ROAD_SIGHT_CATALOG)')
CATALOG = Path(SOURCE)

# What one test car (2020 G12 750i, 2026-11-28) did with each service while driving:
# these sent data,
SENT_ON_TEST_CAR = {0xD024, 0xD537, 0xD004, 0xD029, 0xD00A, 0xD534, 0x3540, 0xD536, 0xF139, 0xD539, 0x3539, 0x3532, 0xD028, 0xD027,
                    0xFB09,  # BMW's scene: its road users and the hands-off plate showed with 0.5.1 on 2026-11-29 (owner's report)
                    0xFB16, 0xFB23}  # the map's path and answers, and the current link: on the Map page of 0.7.0, 2026-11-30
# and this one was offered by a unit but stayed silent.
OFFERED_ON_TEST_CAR = {0xD009}
# Services that car never offered are left out (lists up to version 0.2.0 had them).
GROUPS = [
    ('Lanes', ['de.bmw.environmentalmodel.LaneBoundaries', 'de.bmw.environmentalmodel.LaneBoundariesLegacy',
               'de.bmw.environmentalmodel.Lanes', 'de.bmw.environmentalmodel.Road',
               'de.bmw.environmentalmodel.LanePreciseLocalization']),
    ('Signs', ['de.bmw.environmentalmodel.SignRecognitionFrontCamera', 'de.bmw.environmentalmodel.SignRecognitionFrontCameraLegacy',
               'de.bmw.dass.TrafficSignRecognition']),
    ('Lights', ['de.bmw.environmentalmodel.TrafficLightRecognitionFrontCameraLegacy']),
    ('Objects', ['de.bmw.environmentalmodel.ObjectRecognitionFrontCamera2', 'de.bmw.environmentalmodel.DAADataServer',
                 'de.bmw.dass.GapVehicleAhead', 'de.bmw.dass.ParkDistanceInformation']),
    ('Conditions', ['de.bmw.environmentalmodel.environmentalconditions.Weather', 'de.bmw.environmentalmodel.EgoMotionLegacy']),
    # The head unit's own "Sicht/Absicht" service: the finished scene its SAbController makes from the
    # assistance computer's data for the Assisted Driving View.
    ('Driving view', ['de.bmw.infotainment.navigation.sichtabsicht.SichtAbsicht',
                      # The road as connected lane pieces, from the assistance computer of newer cars. Not tried on a car.
                      'de.bmw.dass.pad.communication.RoadOutputAssistedDrivingView']),
    # The navigation's own word on the road: the type of the road the car is on, its name and the next
    # junction, and the map's most probable path. Location data: the app never writes these to the log.
    ('Navigation', ['de.bmw.infotainment.navigation.currentlinkinfo.CurrentLinkInfo',
                    'de.bmw.infotainment.navigation.guiding.Guidance',
                    'de.bmw.infotainment.navigation.mapdata.MapData',
                    # Two older signals about the lane row: the short form the head unit sends to the instrument
                    # cluster, and a unit's word to the navigation on the number of lanes and the car's lane.
                    # Shown as sent; whether this car gives either to an app is not known.
                    'de.bmw.infotainment.LaneGuiding', 'de.bmw.infotainment.FeedbackLaneGuiding']),
    # Where the car is, from 0.9.2: for the downloaded map, where the navigation's map sends no road ahead
    # (position.js). Five services, used in this order, the later ones standing by: the navigation's own, the
    # head unit's satellite receiver, the car's network, and two whose form the head unit's software does not
    # show. None has been tried on a car. Their values are never kept, shown or logged (SECRET_GROUPS).
    ('Position', ['de.bmw.infotainment.navigation.positioning.Positioning',
                  'de.bmw.infotainment.navigation.PositioningCAN',
                  'de.bmw.infotainment.GPSData',
                  'de.bmw.infotainment.navigation.externalize.adasng.Positioning',
                  'de.bmw.sensors.gnss.GnssPositioning']),
]
# Two services share their last name: the second gets one of its own inside this app.
NAMES = {'de.bmw.infotainment.navigation.externalize.adasng.Positioning': 'AssistPositioning'}
ONLY_EVENTS = {'de.bmw.infotainment.navigation.guiding.Guidance': [],
               'de.bmw.infotainment.navigation.externalize.adasng.Positioning': ['deadReckoningPosition', 'gPSPosition'],
               'de.bmw.sensors.gnss.GnssPositioning': ['positioning']}
# Of a service with many fields only these are subscribed.
ONLY_FIELDS = {'de.bmw.infotainment.navigation.guiding.Guidance':
               ['currentLaneGuiding', 'currentRoad', 'guidanceState', 'isOnGuidableRoad', 'nextIntersection'],
               'de.bmw.infotainment.navigation.positioning.Positioning': ['currentLocation', 'rawPositionData'],
               'de.bmw.infotainment.navigation.PositioningCAN': ['statusGpsPosition', 'statusGpsPositionExtension'],
               'de.bmw.infotainment.GPSData': ['GPSPositionCAN', 'GPSPositionExtendedCAN']}
# The one question the app asks: the map's attributes (shape, lanes) of the links ahead. A read; see mapask.js.
METHODS = {'de.bmw.infotainment.navigation.mapdata.MapData': ['getDataAttributesForLinks']}
PRIVATE_GROUPS = {'Navigation'}
# The position services say where the car is, to the metre: the app keeps none of their values, so no page can
# show one and nothing can log one. Their pages show counts only.
SECRET_GROUPS = {'Position'}


def main():
    catalog = json.loads(CATALOG.read_text(encoding='utf-8'))
    interfaces, instances = catalog['interfaces'], catalog['instanceIDs']
    services, signals, skipped = [], {}, []
    for group, names in GROUPS:
        for name in names:
            spec = interfaces.get(name)
            if not spec:
                skipped.append(name)
                continue
            events = sorted(spec.get('events', {}))
            if name in ONLY_EVENTS:
                events = [e for e in events if e in ONLY_EVENTS[name]]
            fields = sorted(f for f, x in spec.get('fields', {}).items() if 'notifier' in x)
            if name in ONLY_FIELDS:
                fields = [f for f in fields if f in ONLY_FIELDS[name]]
            methods = [m for m in METHODS.get(name, []) if m in spec.get('methods', {})]
            if not events and not fields:
                skipped.append(name)
                continue
            inst = instances.get(name, {})
            instance = '1' if '1' in inst or not inst else sorted(inst)[0]
            sid = spec['serviceId']
            evidence = 'S' if sid in SENT_ON_TEST_CAR else 'O' if sid in OFFERED_ON_TEST_CAR else 'N'
            short = NAMES.get(name, name.split('.')[-1])
            services.append({'iface': name, 'name': short, 'group': group, 'id': sid, 'instance': instance,
                             'evidence': evidence, 'events': events, 'fields': fields, 'methods': methods,
                             'private': group in PRIVATE_GROUPS, 'secret': group in SECRET_GROUPS})
            block = {'_instances': instance, '_optional': group + ': ' + short}
            for field in fields:
                block[field] = 's'
            if methods:
                block['_methods'] = methods
            if events:
                block['_broadcasts'] = events
            signals[name] = block
    lines = ["'use strict';",
             '// Generated by tools/gen_services.py from the owner\'s interface catalog. Names only; do not edit by hand.',
             '// evidence, from one test car: S = sent data, O = offered but silent, N = not seen.',
             'module.exports = ' + json.dumps(services, indent=1) + ';', '']
    (APP / 'services.js').write_text('\n'.join(lines), encoding='utf-8', newline='\n')
    manifest_path = APP / 'app.json'
    manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
    manifest['signals'] = signals
    manifest_path.write_text(json.dumps(manifest, indent=1) + '\n', encoding='utf-8', newline='\n')
    names = [s['name'] for s in services]
    assert len(set(names)) == len(names), 'two services with one name: ' + str(sorted(n for n in names if names.count(n) > 1))
    total = sum(len(s['events']) + len(s['fields']) for s in services)
    print('services', len(services), 'subscriptions', total, 'not in catalog or empty:', skipped)


if __name__ == '__main__':
    main()
