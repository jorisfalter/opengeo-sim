#!/usr/bin/env python3
"""Can an unpaved runway be found in the photograph the world is drawn on?

Outside the countries with their own aerial photography the ground is
Sentinel-2 cloudless, ten metres to the pixel. A grass or dirt strip is 18 to
30 m wide. This takes unpaved strips at random from the airport index, eight
per continent with a fixed seed, and reads the photograph across each: the
grey of the strip against the grey of the ground 50 to 90 m to either side,
at twenty stations along the middle 70 % of its length.

The index line is not always on the strip, so the strip is looked for up to
40 m either side of it and the best place counts. "Found" is a strip that
differs from its surroundings by 8 grey levels of 255 and by more than those
surroundings differ among themselves.

  python3 scripts/strip-survey.py            # the table
  SEED=7 python3 scripts/strip-survey.py     # another forty-eight

Tiles are cached in data/strip-survey/ (not committed); one request at a time.
"""
import io
import json
import math
import os
import random
import sys
import time
import urllib.request
from statistics import mean, pstdev

from PIL import Image

Z = 14
URL = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg'
CACHE = 'data/strip-survey'
SEED = int(os.environ.get('SEED', '2026'))
PER = int(os.environ.get('PER', '8'))
os.makedirs(CACHE, exist_ok=True)


def continent(lat, lon):
    if lon < -30:
        return 'North America' if lat > 12 else 'South America'
    if (lon >= 110 and lat < -10) or ((lon < -150 or lon > 165) and lat < 30):
        return 'Oceania'
    if -30 <= lon < 45 and lat >= 36:
        return 'Europe'
    if -20 <= lon < 52 and lat < 36 and not (lon > 34 and lat > 12):
        return 'Africa'
    return 'Asia'


tiles = {}


def tile(x, y):
    key = (x, y)
    if key in tiles:
        return tiles[key]
    path = f'{CACHE}/{Z}-{x}-{y}.jpg'
    if not os.path.exists(path):
        req = urllib.request.Request(URL.format(z=Z, x=x, y=y), headers={'User-Agent': 'strip-survey'})
        with urllib.request.urlopen(req, timeout=30) as res:
            data = res.read()
        with open(path, 'wb') as out:
            out.write(data)
        time.sleep(0.3)
    tiles[key] = Image.open(path).convert('L').load()
    return tiles[key]


def grey(lat, lon):
    n = 2 ** Z
    fx = (lon + 180) / 360 * n
    rad = math.radians(lat)
    fy = (1 - math.log(math.tan(rad) + 1 / math.cos(rad)) / math.pi) / 2 * n
    x, y = int(fx), int(fy)
    return tile(x, y)[min(255, int((fx - x) * 256)), min(255, int((fy - y) * 256))]


raw = json.load(open('public/airports/index.json'))
pools = {}
for ident, name, lat, lon, _elev, country, runways, *_ in raw['airports']:
    if not runways:
        continue
    r = runways[0]
    # Soft, with both ends surveyed, and long enough to be a strip.
    if r[6] != 'soft' or r[0] is None or r[4] < 1500:
        continue
    pools.setdefault(continent(lat, lon), []).append((ident, name, country, r))

rng = random.Random(SEED)
rows = []
for where in ['Europe', 'Africa', 'Asia', 'North America', 'South America', 'Oceania']:
    pool = sorted(pools.get(where, []))
    for ident, name, country, r in rng.sample(pool, min(PER, len(pool))):
        le_lat, le_lon, he_lat, he_lon, _len_ft, width_ft = r[:6]
        m_lat = 111320.0
        m_lon = 111320.0 * math.cos(math.radians(le_lat))
        dx, dy = (he_lon - le_lon) * m_lon, (he_lat - le_lat) * m_lat
        length = math.hypot(dx, dy)
        if length < 300:
            continue
        ux, uy = dx / length, dy / length
        nx, ny = -uy, ux

        def at(along, across):
            return grey(le_lat + (uy * along + ny * across) / m_lat, le_lon + (ux * along + nx * across) / m_lon)

        stations = [length * (0.15 + 0.7 * i / 19) for i in range(20)]
        try:
            best = None
            for shift in range(-40, 41, 10):
                strip = [at(s, shift) for s in stations]
                sides = [at(s, shift + side * d) for s in stations for side in (-1, 1) for d in (50, 70, 90)]
                contrast = abs(mean(strip) - mean(sides))
                noise = pstdev(sides)
                if best is None or contrast - noise > best[0] - best[1]:
                    best = (contrast, noise, shift)
        except Exception as error:  # a tile that could not be had
            print(f'{ident}: {error}', file=sys.stderr)
            continue
        contrast, noise, shift = best
        rows.append((where, ident, country, length, (width_ft or 0) * 0.3048, contrast, noise, shift,
                     contrast >= 8 and contrast > noise, name))

print(f'seed {SEED}: {len(rows)} unpaved strips, Sentinel-2 cloudless at zoom {Z}\n')
print('field    where           length  width  contrast  noise  shift  found')
for where, ident, country, length, width, contrast, noise, shift, found, name in rows:
    print(f'{ident:8} {where:15} {length:6.0f} {width:6.0f} {contrast:9.1f} {noise:6.1f} {shift:6d}  '
          f'{"yes" if found else "no ":3}  {name[:32]} ({country})')
found = sum(1 for row in rows if row[8])
print(f'\nfound in the photograph: {found} of {len(rows)}')
for where in dict.fromkeys(row[0] for row in rows):
    own = [row for row in rows if row[0] == where]
    print(f'  {where:15} {sum(1 for row in own if row[8])} of {len(own)}')
