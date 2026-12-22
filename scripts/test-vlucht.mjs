// Run after npm run build. A fresh profile keeps the OSM cache out of the test.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { preview } from 'vite';

const airports = JSON.parse(await readFile('dist/airports/index.json', 'utf8')).airports;
const fields = ['KHZD', 'KPHT'].map(id => airports.find(row => row[0] === id));
const started = Date.now();
const profile = await mkdtemp(join(tmpdir(), 'opengeo-vlucht-'));
let server, browser, socket;
try {
  server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } });
  browser = spawn(process.env.CHROME ?? 'google-chrome', [
    '--headless=new', '--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
    '--window-size=640,480', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
  ], { stdio: 'ignore' });
  await once(browser, 'spawn');
  let port;
  for (let i = 0; i < 100 && !port; i++) {
    await sleep(100);
    port = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split('\n')[0];
  }
  if (!port) throw Error('Chrome start niet');
  const pages = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  socket = new WebSocket(pages.find(t => t.type === 'page').webSocketDebuggerUrl);
  await once(socket, 'open', { signal: AbortSignal.timeout(10000) });
  let id = 0;
  async function send(method, params = {}) {
    socket.send(JSON.stringify({ id: ++id, method, params }));
    const signal = AbortSignal.timeout(300000);
    for (;;) {
      const [event] = await once(socket, 'message', { signal });
      const reply = JSON.parse(event.data);
      if (reply.id !== id) continue;
      if (reply.error) throw Error(reply.error.message);
      return reply.result;
    }
  }
  async function evaluate(expression) {
    const { result, exceptionDetails } = await send('Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: '(' + fixtures + ')(' + JSON.stringify(fields) + ')' });
  await send('Page.navigate', { url: server.resolvedUrls.local[0] +
    'fly.html?start=KHZD&gate=A1&fdm=simple&time=2026-12-20T06:00:00Z&wind=0&bare&vol=0&rain=0' });
  const until = Date.now() + 150000;
  while (!await evaluate('!!window.__fly')) {
    if (Date.now() > until) throw Error(await evaluate('document.body.innerText.slice(-300)'));
    await sleep(500);
  }
  console.log(await evaluate('(' + flight + ')(' + JSON.stringify(fields) + ')'));
  console.log('Vlucht voltooid in ' + ((Date.now() - started) / 1000).toFixed(1) + ' s');
} finally {
  socket?.close();
  if (browser?.pid && browser.exitCode === null && !browser.signalCode) {
    const closed = once(browser, 'exit');
    browser.kill();
    const timer = setTimeout(() => browser.kill('SIGKILL'), 5000);
    await closed;
    clearTimeout(timer);
  }
  await server?.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5 });
}

// Two small Overpass responses. Runways come from the production index,
// taxi lanes and stand names are synthetic. Route selection, graph building,
// terrain probes and the airport switch all run in the application.
function fixtures(fields) {
  const fetchReal = window.fetch;
  window.fetch = async (url, options) => {
    if (!String(url).endsWith('/api/interpreter')) return fetchReal(url, options);
    const query = decodeURIComponent(String(options.body));
    const lat = Number(query.match(/around:\d+,([^,]+)/)?.[1]);
    const [field] = [...fields].sort((a, b) => Math.abs(a[2] - lat) - Math.abs(b[2] - lat));
    const [id, , centre, , , , [[a, b, c, d, , , , le, he]]] = field;
    if (!(Math.abs(centre - lat) < 0.02)) return new Response(null, { status: 404 });
    const origin = id === 'KHZD';
    const cos = Math.cos(a * Math.PI / 180);
    const heading = Math.atan2((d - b) * cos, c - a);
    const node = (id, lat, lon, tags) => ({ type: 'node', id, lat, lon, tags });
    const way = (id, nodes, aeroway, ref) => ({ type: 'way', id, nodes, tags: { aeroway, ref } });
    const t = origin ? 0.05 : 0.8;
    const x = a + t * (c - a), y = b + t * (d - b);
    const apron = (id, m, tags) => node(id, x - Math.sin(heading) * m / 111320,
      y + Math.cos(heading) * m / (111320 * cos), tags);
    return Response.json({ elements: [
      node(1, a, b), node(2, x, y), node(3, c, d),
      apron(4, 70), apron(5, 160, { aeroway: 'parking_position', ref: origin ? 'A1' : 'B2' }),
      way(6, [1, 2, 3], 'runway', le + '/' + he), way(7, [2, 4, 5], 'taxiway', 'T'),
    ] });
  };
}

async function flight([from, to]) {
  const f = window.__fly, { aircraft: a, sim, taxi, lights } = f;
  const log = [];
  const check = (ok, message) => {
    if (!ok) throw Error([...log, message, JSON.stringify(a)].join('\n'));
  };
  const wait = async (test, label) => {
    const end = performance.now() + 30000;
    while (!test()) {
      check(performance.now() < end, label + ' (' + lights.runway + ', ' + lights.count + ')');
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  };
  f.viewer.resolutionScale = 0.3;
  const ft = 0.3048;
  const read = () => Number(document.querySelector('[data-el="alt"]').textContent);
  const lamps = async id => {
    await wait(() => lights.runway?.startsWith(id + '/') && lights.count > 50 && lights.glow > 0,
      'Geen nachtverlichting ' + id);
    log.push(lights.runway + ' · ' + lights.count + ' lampen · ' + read() + ' ft');
  };
  const point = (lat, lon) => ({ lat, lon });
  const vector = (start, end) => {
    const north = (end.lat - start.lat) * 111320;
    const east = (end.lon - start.lon) * 111320 * Math.cos(start.lat * Math.PI / 180);
    return { course: Math.atan2(east, north), distance: Math.hypot(north, east) };
  };
  const ends = row => {
    const [x, y, u, v] = row[6][0];
    return [point(x, y), point(u, v)];
  };
  const [begin, far] = ends(from), [threshold, finish] = ends(to);
  const clamp = value => Math.max(-1, Math.min(1, value));
  const dt = 0.05;
  let ground;
  const step = (throttle, pitch = 0, roll = 0) => sim.step({ pitch, roll, throttle }, dt, ground);
  const stop = () => {
    sim.setBrakes(true);
    for (let i = 0; a.speed > 0 && i < 1000; i++) step(-1);
    step(0);
    check(a.onGround && a.speed === 0, 'Niet stil op de grond');
  };
  // Set the heading directly to make tight turns at taxi speed,
  // driving every metre through the model, including the stop at the end.
  const follow = () => {
    const points = taxi.update(a)?.points;
    check(points?.length >= 3, 'Geen route via taxibanen');
    sim.setBrakes(false);
    for (const p of points) {
      for (let i = 0; i < 4000; i++) {
        const { course, distance } = vector(a, p);
        if (distance < 1) break;
        a.heading = course;
        step(a.speed < 4 ? 0.3 : 0);
      }
      check(vector(a, p).distance < 1, 'Taxipunt gemist');
    }
    stop();
    taxi.update(a);
    check(taxi.parked, 'Aankomst niet herkend');
    log.push(taxi.kind + ' via ' + points.length + ' punten, stil');
  };
  const graph = f.fieldGround;
  check(sim.name === 'point-mass', 'Onverwacht vluchtmodel');
  check(graph?.stands[0]?.ref === 'A1' && vector(a, graph.stands[0]).distance < 3, 'Start mist stand A1');
  await lamps(from[0]);
  f.pause(true);
  check(Number.isFinite(f.datum) && f.datum >= -110 && f.datum <= 90 &&
    Math.abs(read() - from[4]) < 20 && Math.abs(read() - (a.alt - f.datum) / ft) <= 5, 'Hoogtemeter bij vertrek');
  ground = f.groundHeight(a.lat, a.lon);
  await taxi.request(a);
  check(taxi.kind === 'runway', 'Geen vertrekroute');
  follow();

  a.heading = vector(begin, far).course;
  sim.setBrakes(false);
  for (let i = 0; i < 1200 && a.agl < 65; i++) step(a.speed < 52 ? 1 : 0.38, 0.32);
  check(!a.onGround && a.agl >= 65 && vector(begin, a).distance < vector(begin, far).distance,
    'Niet binnen de baan opgestegen');
  await wait(() => !taxi.active, 'Vertrekroute blijft actief in de lucht');
  check(!taxi.ground, 'Oude taxigraaf blijft beschikbaar na vertrek');
  log.push('Klim tot ' + Math.round(a.agl) + ' m boven de baan');

  // Capture final 5 km out. Bank towards a moving point on the extended
  // centreline, then descend at three degrees towards the touchdown zone.
  // Sample the arrival strip independently of the departure datum.
  // Keep the runway flat during the accelerated steps.
  ground = await f.terrainService.prime(to[2], to[3]);
  check(Number.isFinite(ground), 'Geen terrein op bestemming');
  const course = vector(threshold, finish).course;
  const relative = () => {
    const v = vector(threshold, a);
    return { along: v.distance * Math.cos(v.course - course), cross: v.distance * Math.sin(v.course - course) };
  };
  for (let i = 0; i < 15000 && !a.onGround; i++) {
    const { along, cross } = relative();
    const aim = course - Math.atan2(cross, Math.max(450, -along - 5000));
    const error = aim - a.heading;
    const target = Math.min(110, (40 - along) * Math.tan(Math.PI / 60));
    const vs = Math.min(7, Math.max(-5, (ground + target - a.alt) / 4));
    if (i === 4000) {
      // Let the real frame loop see cruise as well as rotation and landing.
      await new Promise(resolve => requestAnimationFrame(resolve));
      check(!taxi.active && !a.onGround, 'Onverwachte route of landing onderweg');
    }
    const speed = 51;
    const throttle = Math.max(0, Math.min(1, a.throttle + (speed - a.speed) * 0.015));
    step(throttle, Math.asin(vs / a.speed) / (25 * Math.PI / 180),
      clamp(2 * Math.atan2(Math.sin(error), Math.cos(error))));
  }
  const { along, cross } = relative();
  log.push('Landing op ' + Math.round(along) + ' m, afwijking ' + cross.toFixed(1) + ' m');
  check(a.onGround && !a.hardLanding && along > 0 && along < 600 && Math.abs(cross) < 12, 'Landing gemist');
  stop();
  check(relative().along < vector(threshold, finish).distance, 'Doorgeschoten');
  // Only the application can issue the inbound clearance.
  let tower = 0, beforeTower;
  const request = taxi.request.bind(taxi);
  taxi.request = (aircraft, options) => {
    if (options?.tower) {
      // The tower fetch itself could mask a stale map from the first field.
      beforeTower = f.fieldGround;
      tower++;
    }
    return request(aircraft, options);
  };
  f.pause(false);
  await wait(() => taxi.kind === 'stand', 'Toren geeft geen route');
  f.pause(true);
  await lamps(to[0]);
  check(tower === 1, 'Verwacht één torenroute');
  check(beforeTower?.stands[0]?.ref === 'B2', 'Veldkaart vóór de torenroute is niet die van KPHT');
  check(f.fieldGround !== graph && f.runwayCheck()?.ident === to[0] &&
    f.fieldGround.stands[0]?.ref === 'B2' && taxi.target.ref === 'B2', 'Verkeerde veldgegevens');
  check(Math.abs(read() - to[4]) < 35 && Math.abs(read() - (a.alt - f.datum) / ft) <= 5, 'Hoogtemeter bij aankomst');
  follow();
  check(vector(a, taxi.target).distance < 8, 'Stand gemist');
  return log.join('\n');
}
