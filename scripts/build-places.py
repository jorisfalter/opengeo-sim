#!/usr/bin/env python3
"""Towns of 5,000 and more, from GeoNames (CC BY 4.0), in cells of ten degrees.

  python3 scripts/build-places.py <dir with cities5000.txt and admin1CodesASCII.txt>

Both come from https://download.geonames.org/export/dump/ . Writes
public/places/<lat>_<lon>.json, named after the south-west corner, and
public/places/index.json with the list of cells that exist, and
million.json with the cities of a million for a map zoomed far out. In a cell:
  regions: names; places: [name, lat, lon, population, region index, country],
largest first.

This empties public/places/, so write the towns the search box reads again
afterwards: node scripts/build-town-search.mjs
"""
import collections, json, os, re, shutil, sys

source = sys.argv[1]
out = os.path.join(os.path.dirname(__file__), '..', 'public', 'places')
regions = {}
for line in open(os.path.join(source, 'admin1CodesASCII.txt'), encoding='utf-8'):
    code, name, *_ = line.rstrip('\n').split('\t')
    regions[code] = name
cells = collections.defaultdict(list)
for line in open(os.path.join(source, 'cities5000.txt'), encoding='utf-8'):
    r = line.rstrip('\n').split('\t')
    name, lat, lon, kind, country, pop = r[1], float(r[4]), float(r[5]), r[7], r[8], int(r[14])
    # A quarter of a city, a ruin, or "Paris 15 Vaugirard" is not a town.
    if kind in ('PPLX', 'PPLQ', 'PPLH', 'PPLW') or re.search(r'\d', name) or pop < 5000:
        continue
    key = (int(lat // 10) * 10, int(lon // 10) * 10)
    cells[key].append((name, round(lat, 3), round(lon, 3), pop, regions.get(f'{country}.{r[10]}', ''), country))
shutil.rmtree(out, ignore_errors=True)
os.makedirs(out)
total = 0
for (lat, lon), rows in cells.items():
    rows.sort(key=lambda row: -row[3])
    names = sorted({row[4] for row in rows})
    at = {name: i for i, name in enumerate(names)}
    data = {'regions': names, 'places': [[*row[:4], at[row[4]], row[5]] for row in rows]}
    text = json.dumps(data, ensure_ascii=False, separators=(',', ':'))
    total += len(text.encode())
    open(os.path.join(out, f'{lat}_{lon}.json'), 'w', encoding='utf-8').write(text)
million = sorted((row for rows in cells.values() for row in rows if row[3] >= 1000000), key=lambda row: -row[3])
json.dump([row[:4] for row in million], open(os.path.join(out, 'million.json'), 'w', encoding='utf-8'),
          ensure_ascii=False, separators=(',', ':'))
json.dump(sorted(f'{a}_{b}' for a, b in cells), open(os.path.join(out, 'index.json'), 'w'), separators=(',', ':'))
print(len(cells), 'cells', sum(map(len, cells.values())), 'places', total // 1024, 'kB')
