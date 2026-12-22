// Towers in the sea that are not there.
//
// The global terrain has places where a handful of points stand hundreds of
// metres above open water: four round Corsica, up to 1,600 m, one of them in
// the harbour of Ajaccio. Seen from Figari it is a blue tower on the horizon,
// blue because the water mask still says sea. It is in the data and not in
// the drawing, so it is taken out where the data comes in, and the flight
// model, which samples the same provider, stops being able to hit it.
//
// A list and not a rule. "Stands far above everything round it" also
// describes the Matterhorn at a coarse level, and at a fine level the tower
// is dozens of points that all have high neighbours. Each circle was checked
// against IGN's own heights (22 December 2026): sea all through it, and the
// nearest land outside. Found with a sweep of 38.5-44.6 N, 6-13 E at level
// ten; elsewhere nobody has looked.
export const SPIKES = [
  { lat: 41.39122, lon: 9.1238, radiusM: 300, seaM: 48 },
  { lat: 41.44085, lon: 9.0689, radiusM: 345, seaM: 48 },
  { lat: 42.39465, lon: 8.59881, radiusM: 405, seaM: 48 },
  { lat: 41.9131, lon: 8.7447, radiusM: 445, seaM: 48 },
];

const M = 111320;
const DEG = 180 / Math.PI;

/**
 * Flattens what stands inside a circle. `quantized` is u, v and height, each
 * 0 to 32767, one after the other; `box` is the tile in degrees. Returns how
 * many points it moved.
 */
export function flatten(quantized, minM, maxM, box, spikes = SPIKES) {
  const n = quantized.length / 3;
  const span = maxM - minM;
  if (!(span > 0)) return 0;
  let moved = 0;
  for (const s of spikes) {
    const k = Math.cos(s.lat / DEG) * M;
    const dLat = s.radiusM / M;
    const dLon = s.radiusM / k;
    if (s.lat + dLat < box.south || s.lat - dLat > box.north
      || s.lon + dLon < box.west || s.lon - dLon > box.east) continue;
    const sea = Math.round(Math.min(1, Math.max(0, (s.seaM - minM) / span)) * 32767);
    for (let i = 0; i < n; i += 1) {
      const lon = box.west + (quantized[i] / 32767) * (box.east - box.west);
      const lat = box.south + (quantized[n + i] / 32767) * (box.north - box.south);
      if (Math.hypot((lat - s.lat) * M, (lon - s.lon) * k) > s.radiusM) continue;
      if (quantized[2 * n + i] === sea) continue;
      quantized[2 * n + i] = sea;
      moved += 1;
    }
  }
  return moved;
}

/** Puts `flatten` between a Cesium terrain provider and whoever asks it. */
export function withoutSpikes(provider) {
  const inner = provider.requestTileGeometry.bind(provider);
  provider.requestTileGeometry = (x, y, level, request) => {
    const asked = inner(x, y, level, request);
    return asked?.then((data) => {
      if (data?._quantizedVertices) {
        const r = provider.tilingScheme.tileXYToRectangle(x, y, level);
        flatten(data._quantizedVertices, data._minimumHeight, data._maximumHeight, {
          west: r.west * DEG, east: r.east * DEG, south: r.south * DEG, north: r.north * DEG,
        });
      }
      return data;
    });
  };
  return provider;
}
