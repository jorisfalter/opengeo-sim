#!/usr/bin/env python3
"""Which airfields a national service does not really photograph.

France pixelates its air bases into a mosaic of flat blocks, and dice.js
skips the twenty-four that measurement found. Spain does something else to
the same kind of field: it smears it. A smear has no block boundaries, so the
French test's `grid` number cannot see it, and a third number is needed.

Three zoom-19 tiles along each runway, four numbers each, on the grey:

  flat   share of horizontally adjacent pixels differing by 2 or less
  grid   share of all horizontal gradient in the busiest 12% of columns
  detail mean absolute horizontal gradient — what a smear destroys
  sd     standard deviation of the tile

  python3 scripts/photo-check.py ES            # Spain, through PNOA
  python3 scripts/photo-check.py PT            # Portugal, through DGT
  python3 scripts/photo-check.py PL            # and BE (Wallonia), CZ, EE, JP, CA (Quebec)

One country at a time: the tiles come from that country's own service, and
which service to ask is the first argument. MIN_FT=0 widens the net from the
kilometre of hard runway the dice can offer to every paved field there is.
"""
import json
import math
import os
import sys
import time
import urllib.request
from statistics import median

from PIL import Image
import io

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INDEX = os.path.join(HERE, 'public', 'airports', 'index.json')
PNOA = ('https://www.ign.es/wmts/pnoa-ma?service=WMTS&request=GetTile&version=1.0.0'
        '&layer=OI.OrthoimageCoverage&style=default&format=image/jpeg'
        '&tilematrixset=GoogleMapsCompatible&TileMatrix={z}&TileRow={y}&TileCol={x}')
DGT = ('https://geo.dgterritorio.gov.pt/wms/ortos2018?service=WMS&version=1.3.0'
       '&request=GetMap&layers=Ortos2018-RGB&styles=&crs=EPSG:3857&bbox={bbox}'
       '&width=256&height=256&format=image/jpeg&transparent=false')
WMS = ('service=WMS&version=1.3.0&request=GetMap&styles=&crs=EPSG:3857&bbox={bbox}'
       '&width=256&height=256&format=image/jpeg&layers=')
OTHER = {
    'BE': 'https://geoservices.wallonie.be/arcgis/services/IMAGERIE/ORTHO_LAST/MapServer/WMSServer?' + WMS + '0',
    'CZ': 'https://ags.cuzk.gov.cz/arcgis1/rest/services/ORTOFOTO_WM/MapServer/tile/{z}/{y}/{x}',
    'PL': ('https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMTS/StandardResolution?SERVICE=WMTS'
           '&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTOFOTOMAPA&STYLE=default&FORMAT=image/jpeg'
           '&TILEMATRIXSET=EPSG:3857&TILEMATRIX=EPSG:3857:{z}&TILEROW={y}&TILECOL={x}'),
    'EE': 'https://tiles.maaamet.ee/tm/tms/1.0.0/foto@GMC/{z}/{x}/{tms}.jpg',
    'JP': 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg',
    'CA': 'https://servicesmatriciels.mern.gouv.qc.ca/erdas-iws/ogc/wms/Imagerie_Continue?' + WMS + 'Imagerie_GQ',
}
ZOOM = int(os.environ.get('ZOOM', 19))  # Japan stops at 18
# Half the circumference of the web mercator square, in metres.
HALF = 20037508.342789244
MIN_FT = int(os.environ.get('MIN_FT', 3280))  # a kilometre, which is what the dice can offer


def tile_xy(lat, lon, z):
    n = 2 ** z
    x = int((lon + 180.0) / 360.0 * n)
    r = math.radians(lat)
    y = int((1.0 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2.0 * n)
    return x, y


def tile_url(country, lat, lon):
    """One 256-pixel tile over this point, from that country's own service."""
    x, y = tile_xy(lat, lon, ZOOM)
    if country == 'ES':
        return PNOA.format(z=ZOOM, x=x, y=y)
    # Portugal is a WMS, so the same tile has to be asked for as a box in
    # metres. Mercator y counts down from the north, which is why the two
    # northings come out the way they do.
    n = 2 ** ZOOM
    step = 2 * HALF / n
    west = -HALF + x * step
    north = HALF - y * step
    box = f'{west:.3f},{north - step:.3f},{west + step:.3f},{north:.3f}'
    if country in OTHER:
        return OTHER[country].format(z=ZOOM, x=x, y=y, tms=n - 1 - y, bbox=box)
    return DGT.format(bbox=box)


def fetch(url, tries=3):
    for i in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=30) as r:
                return r.read()
        except Exception:
            if i == tries - 1:
                return None
            time.sleep(1.5 * (i + 1))
    return None


def numbers(blob):
    im = Image.open(io.BytesIO(blob)).convert('L')
    w, h = im.size
    px = im.load()
    total = 0.0
    flat = 0
    pairs = 0
    columns = [0.0] * (w - 1)
    values = []
    for y in range(0, h, 2):           # every other row is plenty and halves the work
        for x in range(w - 1):
            d = abs(px[x, y] - px[x + 1, y])
            total += d
            columns[x] += d
            pairs += 1
            if d <= 2:
                flat += 1
            values.append(px[x, y])
    if pairs == 0 or total == 0:
        return None
    columns.sort(reverse=True)
    busiest = max(1, int(len(columns) * 0.12))
    mean = sum(values) / len(values)
    sd = (sum((v - mean) ** 2 for v in values) / len(values)) ** 0.5
    return {
        'flat': flat / pairs,
        'grid': sum(columns[:busiest]) / total,
        'detail': total / pairs,
        'sd': sd,
    }


def along(runway, t):
    lat1, lon1, lat2, lon2 = runway[0], runway[1], runway[2], runway[3]
    return lat1 + (lat2 - lat1) * t, lon1 + (lon2 - lon1) * t


def main():
    countries = [c.upper() for c in sys.argv[1:]] or ['ES']
    data = json.load(open(INDEX, encoding='utf8'))
    fields = []
    for ident, name, lat, lon, elev, country, runways in data['airports']:
        if country not in countries or not runways:
            continue
        r = runways[0]
        if r[6] != 'hard' or r[4] < MIN_FT:
            continue
        fields.append((ident, name, r))
    print(f'{len(fields)} velden in {",".join(countries)} met {MIN_FT} ft hard asfalt', file=sys.stderr)

    rows = []
    for n, (ident, name, r) in enumerate(fields, 1):
        shots = []
        for t in (0.25, 0.5, 0.75):
            lat, lon = along(r, t)
            blob = fetch(tile_url(countries[0], lat, lon))
            if blob:
                got = numbers(blob)
                if got:
                    shots.append(got)
            time.sleep(0.15)
        if not shots:
            print(f'{ident}: geen tegel', file=sys.stderr)
            continue
        rows.append({
            'ident': ident,
            'name': name,
            'flat': median(s['flat'] for s in shots),
            'grid': median(s['grid'] for s in shots),
            'detail': median(s['detail'] for s in shots),
            'sd': median(s['sd'] for s in shots),
        })
        print(f'{n}/{len(fields)} {ident}', file=sys.stderr)

    rows.sort(key=lambda row: row['detail'])
    print(f'{"ident":10} {"flat":>6} {"grid":>6} {"detail":>7} {"sd":>6}  naam')
    for row in rows:
        print(f'{row["ident"]:10} {row["flat"]:6.3f} {row["grid"]:6.3f} '
              f'{row["detail"]:7.2f} {row["sd"]:6.1f}  {row["name"]}')


if __name__ == '__main__':
    main()
