// The German hostnames share infrastructure. Try independent servers
// before falling back to another address on the same service.
export const MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
  'https://z.overpass-api.de/api/interpreter',
];

export const USER_AGENT = 'opengeo-sim/1.0';
export const backoff = failures => Math.min(30000, 750 * 2 ** (failures - 1));

// An overloaded instance sometimes returns an error page with HTTP 200,
// or partial JSON with a runtime error in "remark".
export async function readOverpass(response) {
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const result = await response.json();
  if (!Array.isArray(result?.elements) || result.remark) throw new Error('incomplete Overpass response');
  return result;
}
