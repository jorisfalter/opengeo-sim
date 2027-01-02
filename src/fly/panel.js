// The head-up display: what you need on the glass to fly the aeroplane by
// hand. Speed on the left, altitude and vertical speed on the right, heading
// along the bottom, and in the middle a horizon with a pitch ladder and a
// flight path marker — the symbol that actually tells you where the aeroplane
// is going, as opposed to where its nose is pointing.
//
// Drawn as one SVG so it stays sharp at any window size and costs nothing to
// update: every frame moves a handful of transforms and rewrites a few labels.

const DEG = 180 / Math.PI;
const W = 1000;
const H = 620;
const PITCH_PX = 9; // pixels per degree on the ladder
const SPEED_PX = 4.4; // pixels per knot
const ALT_PX = 0.2; // pixels per foot

// Offset from the nose in glass units. Work in the pitch ladder's frame
// first so a three-degree descent stays on the GP line even in a bank.
export function flightPathMarker(a) {
  const speed = a.groundSpeed ?? a.speed ?? 0;
  const gamma = Math.atan2(a.vs ?? 0, Math.max(20, speed)) * DEG;
  // Track is undefined at rest. Ease it in during the take-off roll.
  const off = (a.groundTrack ?? a.heading) - a.heading;
  // Limit drift along the horizon. Clipping across the screen instead
  // would move the marker off the glide path in a bank.
  const drift = clamp(Math.atan2(Math.sin(off), Math.cos(off)) * DEG, -12, 12)
    * clamp((speed - 5) / 15, 0, 1);
  const down = a.pitch * DEG - gamma;
  const sin = Math.sin(a.bank);
  const cos = Math.cos(a.bank);
  return {
    // Keep even extreme attitudes inside the ladder, wings included.
    x: clamp(drift * cos + down * sin, -18, 18) * PITCH_PX,
    y: clamp(down * cos - drift * sin, -22, 22) * PITCH_PX,
  };
}

const tape = (count, step, draw) =>
  Array.from({ length: count }, (_, i) => draw(i * step - ((count - 1) * step) / 2)).join('');

// A climb worth the name, in feet a minute: more than the wobble of level flight.
const CLIMBING_FPM = 200;

/**
 * What the glass has to say in red: the warnings for this moment, in order.
 * No document in it, so `scripts/test-firstclimb.mjs` can fly a take-off and
 * read what a visitor would.
 */
export function warningsFor(a, extra = {}, limits = {}) {
  const kias = a.kias ?? 0;
  const fpm = ((a.vs ?? 0) / 0.3048) * 60;
  const left = a.fuelFraction ?? null;
  const warnings = [];
  // Standing on the runway at full thrust and going nowhere is confusing
  // for exactly as long as nobody tells you the brake is on.
  // Power against the brakes is worth saying; power against the brakes with
  // the buckets out is a landing roll, which is not.
  if (a.onGround && extra.brakes && (a.throttle ?? 0) > 0.25 && (extra.reverse ?? 0) < 0.05) {
    warnings.push('BRAKE ON · B or click');
  }
  if (a.stall) warnings.push('STALL');
  // The gear and the flaps have speeds of their own, and the glass is the
  // only place they exist: the flight model will happily hold the gear
  // down at three hundred knots, where a real one tears the doors off.
  // Both are stated with the limit, because a warning that does not say
  // what it wants costs you a guess at the speed you are trying to lose.
  if (limits.vle && a.gear && kias > limits.vle) {
    warnings.push(`GEAR SPEED · ${limits.vle} MAX`);
  }
  const flapLimit = limits.vfe?.[a.flaps ?? 0];
  if (flapLimit && kias > flapLimit) {
    warnings.push(`FLAP SPEED · ${flapLimit} MAX`);
  }
  // Empty tanks are not a caution, they are why the engines stopped.
  if (left !== null && (a.fuelKg ?? 0) <= 0.5) warnings.push('FUEL EMPTY');
  else if (left !== null && left < 0.08) warnings.push('FUEL LOW');
  // Two knots of slack over VMO: the thrust limit settles the aeroplane
  // on the limit itself, and a warning that flickers at the speed you are
  // being held at is noise rather than information. Both numbers come from
  // the type. They used to be the PC-24's, written here as 292 and 0.76,
  // which lit OVERSPEED on a Concorde at 294 knots — a quarter of the way
  // to its VMO of 530.
  if (limits.vmo && kias > limits.vmo + 2) warnings.push('OVERSPEED');
  // The protections, while they have the stick; see jsbsim.js protect().
  else if (a.guard === 'speed') warnings.push('VMO · NOSE HELD UP');
  // The thrust limit used to be a warning here. It is not one: hold the
  // lever at the stop in the cruise and the limit holds MMO for as long as
  // you leave it there, which lit the warning line permanently and taught
  // you to read past it. It belongs on the lever and the N1 figure, where
  // it is a reading rather than an alarm.
  if (a.guard === 'alpha' && !a.stall) warnings.push('ALPHA LIMIT');
  if (limits.mmo && (a.mach ?? 0) > limits.mmo + 0.02) warnings.push('MACH');
  if (extra.aglFt !== null && extra.aglFt < 500 && fpm < -1500 && !a.onGround) {
    warnings.push('SINK RATE');
  }
  // Low with the wheels up, unless climbing away. Without that last part it
  // lit red for 16 to 37 seconds of every take-off, from the moment the gear
  // came up as asked until 700 ft.
  if (!a.gear && extra.aglFt !== null && extra.aglFt < 700 && !a.onGround && fpm < CLIMBING_FPM) {
    warnings.push('GEAR');
  }
  return warnings;
}

/**
 * The two lines that say how the aeroplane is set, as the glass writes them:
 * what you chose (wheels, flaps) and what follows from where you are (on the
 * ground, brake set, spoilers out).
 *
 * They were one line, and that line was as long as its longest moment:
 * "gear · flaps 1 · ground · brake" is what every flight opens with, and it
 * ran into the wind readout standing to the right of it on the same row —
 * "brake" printed through "347/02" on the first screen a visitor sees, and
 * "ground · spoilers" through it on every landing. The second line has a row
 * of its own, with nothing to its right before the heading tape.
 *
 * On the ground the panels are called spoilers whoever raised them: that is
 * what they are doing there, and it keeps the line short of the heading tape.
 */
export function configLines(a, extra = {}) {
  const out = a.groundSpoilers || extra.speedbrake;
  return {
    config: `${a.gear ? 'gear' : 'clean'} · flaps ${a.flapLabel ?? a.flaps ?? 0}`,
    state: [
      a.onGround ? 'ground' : '',
      extra.brakes ? 'brake' : '',
      out ? (a.onGround || a.groundSpoilers ? 'spoilers' : 'speedbrake') : '',
    ]
      .filter(Boolean)
      .join(' · '),
  };
}

/**
 * Where those lines stand in the glass's own units (the viewBox is 1000 wide),
 * and what stands to the right of each: the wind readout beside the first, the
 * box of the heading tape beside the second. `charPx` is one letter of the
 * 16 px label face with its spacing, in a monospace of the usual 0.6 em.
 * `scripts/test-glass.mjs` holds the longest lines against these, and
 * `npm run test:sky` measures the drawn text.
 */
export const GLASS_TEXT = {
  left: 40,
  charPx: 16 * (0.6 + 0.04),
  windX: 330,
  tapeX: 310,
};

export function createPanel(root, { title, attribution, limits = {} }) {
  root.innerHTML = `
    <div class="fly-hud">
      <div class="fly-hud__top">
        <!-- The aeroplane and nothing else. The field, the flight model and
             the list of photographic services used to sit on a second line
             here, where they were read once and then occupied the top left
             corner of the windscreen for the rest of the flight. The credits
             that have to be shown are shown, along the bottom. -->
        <div class="fly-hud__title"><strong>${title}</strong></div>
        <div class="fly-hud__modes">
          <button data-view="cockpit" class="is-active">Cockpit</button>
          <button data-view="chase">Chase</button>
          <button data-view="top" title="Straight down on the aeroplane — scroll to zoom. Useful on the ground, where the corner map is too small to tell one stand from the next.">Top down</button>
          <button data-view="free">Free look</button>
          <button data-action="sound" data-el="soundButton">Sound</button>
          <input type="range" class="fly-hud__volume" data-volume min="0" max="1" step="0.05" title="Volume" aria-label="Volume" hidden>
          <button data-action="map">Map</button>
          <button data-action="traffic" data-el="trafficButton">Traffic</button>
          <button data-action="plan">Plan</button>
          <button data-action="where" title="Back to the start menu — aeroplane, field, runway or stand">Start…</button>
        </div>
      </div>

      <!-- Everything you need to get off the ground, reachable with a
           trackpad alone. A keyboard shortcut nobody can find is not a
           control. -->
      <div class="fly-hud__strip">
        <div class="fly-lever">
          <button data-action="thr-down" title="Throttle back (S)">−</button>
          <div class="fly-lever__bar" data-el="leverTrack" title="Click to set the throttle"><i data-el="leverFill"></i><b data-el="leverCap" hidden></b><span data-el="leverText">0%</span></div>
          <button data-action="thr-up" title="Throttle up (W)">+</button>
        </div>
        <div class="fly-rudder">
          <button data-action="yaw-left" title="Rudder left (Q) — steers the nosewheel on the ground">◀</button>
          <span>RUDDER</span>
          <button data-action="yaw-right" title="Rudder right (E) — steers the nosewheel on the ground">▶</button>
        </div>
        <!-- Held, like the rudder: your head comes back to the front when you
             let go, which is why there is no button to centre it. -->
        <div class="fly-rudder">
          <button data-action="look-left" title="Look 45° further left — click again for 90°, click the other one to come back. Shift+← is a glance that springs back.">◀</button>
          <span>LOOK</span>
          <button data-action="look-right" title="Look 45° further right — click again for 90°, click the other one to come back. Shift+→ is a glance that springs back.">▶</button>
        </div>
        <button data-action="brakes" data-el="brakeButton">Brake</button>
        <button data-action="gear" data-el="gearButton">Gear</button>
        <button data-action="flaps" data-el="flapsButton">Flaps 0</button>
        <button data-action="ap" data-el="apButton">Autopilot</button>
        <button data-action="taxi" data-el="taxiButton">Taxi</button>
        <button data-action="atc" data-el="atcButton" title="ATC (K) — the weather here, and which runway to use">ATC</button>
        <div class="fly-rate">
          <button data-action="rate-down" title="Slower (1)">«</button>
          <span data-el="rateLabel">1×</span>
          <button data-action="rate-up" title="Faster (2)">»</button>
        </div>
      </div>

      <!-- The autopilot, with the three numbers written on it.
           It used to be a key that cycled through modes and captured whatever
           you happened to be doing, so "climb to eight thousand on 240" meant
           first flying to eight thousand on 240 yourself. This is the panel
           that is in the aeroplane instead: a heading, an altitude and a
           speed, each one armed on its own. A row that is not armed is not a
           number the autopilot ignores — it is an axis it leaves to you,
           wings level and the height you have.

           The two boxes take the aeroplane's own numbers. They were 45,000 ft
           and 400 knots for everything, which are a PC-24's, and on a Concorde
           that is an autopilot which cannot be given either the speed or the
           height the aeroplane cruises at. -->
      <div class="fly-ap" data-el="apPanel" hidden>
        <div class="fly-ap__row">
          <button data-action="ap-arm" data-field="hdg" data-el="apArmHdg" title="Fly this heading">HDG</button>
          <button data-action="ap-step" data-field="hdg" data-step="-1" title="Left one degree">−</button>
          <input data-el="apHdg" data-field="hdg" type="number" min="0" max="359" step="1" inputmode="numeric" aria-label="Autopilot heading">
          <button data-action="ap-step" data-field="hdg" data-step="1" title="Right one degree">+</button>
          <span class="fly-ap__unit">°</span>
        </div>
        <div class="fly-ap__row">
          <button data-action="ap-arm" data-field="alt" data-el="apArmAlt" title="Climb or descend to this altitude">ALT</button>
          <button data-action="ap-step" data-field="alt" data-step="-500" title="Five hundred feet down">−</button>
          <input data-el="apAlt" data-field="alt" type="number" min="0" max="${limits.apCeiling ?? 45000}" step="500" inputmode="numeric" aria-label="Autopilot altitude">
          <button data-action="ap-step" data-field="alt" data-step="500" title="Five hundred feet up">+</button>
          <span class="fly-ap__unit">ft</span>
        </div>
        <div class="fly-ap__row">
          <button data-action="ap-arm" data-field="spd" data-el="apArmSpd" title="Hold this indicated airspeed">SPD</button>
          <button data-action="ap-step" data-field="spd" data-step="-5" title="Five knots slower">−</button>
          <input data-el="apSpd" data-field="spd" type="number" min="60" max="${limits.apVmo ?? 400}" step="5" inputmode="numeric" aria-label="Autopilot speed">
          <button data-action="ap-step" data-field="spd" data-step="5" title="Five knots faster">+</button>
          <span class="fly-ap__unit">kt</span>
        </div>
        <div class="fly-ap__row fly-ap__row--wide">
          <button data-action="ap-nav" data-el="apNav" title="Fly the flight plan instead">NAV</button>
          <button data-action="ap-off" data-el="apOff" title="Hand the aeroplane back">OFF</button>
        </div>
      </div>

      <svg class="fly-glass" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
        <defs>
          <clipPath id="ladderClip"><rect x="300" y="60" width="400" height="500" rx="12"/></clipPath>
          <clipPath id="speedClip"><rect x="40" y="170" width="118" height="280"/></clipPath>
          <clipPath id="altClip"><rect x="842" y="170" width="124" height="280"/></clipPath>
          <clipPath id="hdgClip"><rect x="306" y="556" width="388" height="46"/></clipPath>
        </defs>

        <!-- attitude. One group, because all of it — ladder, bank scale,
             aeroplane symbol, flight path marker — describes where the nose
             is, and when you turn your head to look out of the side window it
             is describing something you are no longer looking at. It fades
             out while the head is turned rather than disappearing, so it is
             clear it is still there and still true. -->
        <g data-el="attitude">
        <g clip-path="url(#ladderClip)">
          <g data-el="ladder">
            <!-- The glide path, as a HUD shows it: a dashed line three
                 degrees below the horizon, drawn inside the ladder so it
                 rolls and slides with it. Put the flight path marker on it
                 and the aeroplane is descending at three degrees — which is
                 the approach. Nothing is highlighted, nothing is chased: it
                 is one more line on the ladder, at the one angle that
                 matters on final. -->
            <g data-el="glidePath" class="g-gp is-off">
              <line x1="-136" y1="27" x2="136" y2="27" stroke-dasharray="16 11"/>
              <text x="146" y="32" class="g-small">GP</text>
            </g>
            <g data-el="ladderLines">
              ${tape(37, 5, (angle) => {
                if (angle === 0) {
                  return `<line x1="-210" y1="0" x2="210" y2="0" class="g-horizon"/>`;
                }
                const y = -angle * PITCH_PX;
                const half = angle % 10 === 0 ? 74 : 40;
                const dash = angle < 0 ? ' stroke-dasharray="9 7"' : '';
                const label =
                  angle % 10 === 0
                    ? `<text x="${-half - 10}" y="${y + 5}" class="g-small" text-anchor="end">${Math.abs(angle)}</text>
                       <text x="${half + 10}" y="${y + 5}" class="g-small">${Math.abs(angle)}</text>`
                    : '';
                return `<line x1="${-half}" y1="${y}" x2="${half}" y2="${y}" class="g-line"${dash}/>${label}`;
              })}
            </g>
          </g>
        </g>
        <!-- bank scale and pointer -->
        <g transform="translate(500 310)">
          ${[-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]
            .map((angle) => {
              const long = angle % 30 === 0 || angle === 0;
              const r1 = 196;
              const r2 = long ? 176 : 186;
              const rad = (angle - 90) / DEG;
              return `<line x1="${Math.cos(rad) * r1}" y1="${Math.sin(rad) * r1}" x2="${
                Math.cos(rad) * r2
              }" y2="${Math.sin(rad) * r2}" class="g-line"/>`;
            })
            .join('')}
          <polygon points="0,-200 -11,-182 11,-182" class="g-fill" data-el="bankPointer"/>
          <g data-el="bankIndex"><polygon points="0,-172 -9,-157 9,-157" class="g-bank"/></g>
        </g>
        <!-- the aeroplane itself, and where it is actually going -->
        <g transform="translate(500 310)">
          <path d="M-96 0 h58 l12 14 l12 -14 h58" class="g-plane"/>
          <circle cx="0" cy="0" r="3" class="g-plane"/>
        </g>
        <g data-el="fpv" class="g-fpv">
          <circle cx="0" cy="0" r="13"/><line x1="-13" y1="0" x2="-30" y2="0"/>
          <line x1="13" y1="0" x2="30" y2="0"/><line x1="0" y1="-13" x2="0" y2="-26"/>
        </g>
        </g>

        <!-- airspeed -->
        <rect x="40" y="170" width="118" height="280" class="g-box"/>
        <g clip-path="url(#speedClip)"><g data-el="speedTape">
          ${tape(81, 10, (kt) => {
            const y = kt * SPEED_PX;
            return `<line x1="124" y1="${y}" x2="${kt % 20 === 0 ? 102 : 114}" y2="${y}" class="g-line"/>${
              kt % 20 === 0 ? `<text x="96" y="${y + 6}" class="g-small" text-anchor="end" data-tick="${kt}">—</text>` : ''
            }`;
          })}
        </g></g>
        <path d="M30 288 h104 l20 22 l-20 22 H30 z" class="g-readout"/>
        <text x="128" y="318" class="g-big" text-anchor="end" data-el="ias">0</text>
        <text x="99" y="160" class="g-label" text-anchor="middle">KT IAS</text>
        <text x="99" y="470" class="g-label" text-anchor="middle" data-el="mach"></text>
        <g data-el="vref"><polygon points="158,0 146,-7 146,7" class="g-vref"/></g>
        ${['v1', 'vr', 'v2'].map((v) => `<g data-el="${v}" class="g-vspeed"><path d="M146 0 h16"/><text x="166" y="6" class="g-small">${v.toUpperCase()}</text></g>`).join('')}
        <text x="99" y="138" class="g-label g-vcard" text-anchor="middle" data-el="vcard"></text>

        <!-- altitude -->
        <rect x="842" y="170" width="124" height="280" class="g-box"/>
        <g clip-path="url(#altClip)"><g data-el="altTape">
          ${tape(49, 100, (ft) => {
            const y = ft * ALT_PX;
            return `<line x1="876" y1="${y}" x2="${ft % 500 === 0 ? 900 : 888}" y2="${y}" class="g-line"/>${
              ft % 500 === 0 ? `<text x="908" y="${y + 6}" class="g-small" data-tick="${ft}">—</text>` : ''
            }`;
          })}
        </g></g>
        <path d="M976 288 h-108 l-20 22 l20 22 H976 z" class="g-readout"/>
        <text x="872" y="318" class="g-big" data-el="alt">0</text>
        <text x="904" y="160" class="g-label" text-anchor="middle">FEET</text>
        <text x="848" y="360" class="g-label" data-el="agl">—</text>
        <!-- What the altimeter subscale is set to. It follows the local QNH,
             so the altitude above it is altitude above the sea; set to STD it
             says so, and then the tape reads pressure altitude. -->
        <text x="848" y="386" class="g-label" data-el="qnh"></text>

        <!-- vertical speed -->
        <line x1="980" y1="190" x2="980" y2="430" class="g-line"/>
        ${[-4000, -2000, 0, 2000, 4000]
          .map((fpm) => `<line x1="980" y1="${310 - fpm / 40}" x2="990" y2="${310 - fpm / 40}" class="g-line"/>`)
          .join('')}
        <polygon points="978,0 994,-9 994,9" class="g-fill" data-el="vsPointer"/>
        <text x="996" y="452" class="g-label" text-anchor="end" data-el="vs">0</text>

        <!-- Deviation from the glide path, on a real scale: full deflection is
             the ±0.7° of a glideslope, so one dot here is one dot there. It
             lives in the gap between the pitch ladder and the altitude tape
             and only exists while there is an approach to be off. -->
        <g data-el="gs" class="g-gs is-off">
          <!-- Which runway, over the scale, and how far off the path you are
               beside the needle. It used to say the distance too, in a line
               along the bottom of the glass that ran straight through the
               heading tape: the destination line two inches away was already
               saying how far it was. -->
          <text x="800" y="206" class="g-app" text-anchor="middle" data-el="app">GP</text>
          <line x1="800" y1="222" x2="800" y2="398" class="g-line"/>
          ${[-90, -45, 45, 90]
            .map((y) => `<circle cx="800" cy="${310 + y}" r="3.5" class="g-line"/>`)
            .join('')}
          <line x1="784" y1="310" x2="816" y2="310" class="g-gp-zero"/>
          <polygon points="800,-11 812,0 800,11 788,0" class="g-gs-pointer" data-el="gsPointer"/>
          <text x="776" y="316" class="g-app" text-anchor="end" data-el="appDev"></text>
        </g>

        <!-- fuel: how much is left, and how long that lasts at this moment's
             flow. The bar is the honest part — a number alone does not say
             whether 900 kg is most of the tank or the last of it.
             It sits here, in the gap between the pitch ladder and the
             altitude tape, because that is the one part of the glass nothing
             else uses: under the altitude tape, where it went first, the
             moving map covers it. -->
        <text x="706" y="396" class="g-label">FUEL</text>
        <rect x="706" y="406" width="124" height="13" class="g-box"/>
        <rect x="708" y="408" width="120" height="9" class="g-fuelbar" data-el="fuelBar"/>
        <text x="830" y="446" class="g-mid" text-anchor="end" data-el="fuel">—</text>
        <text x="830" y="468" class="g-label" text-anchor="end" data-el="fuelTime"></text>

        <!-- heading -->
        <rect x="310" y="556" width="380" height="46" class="g-box"/>
        <g clip-path="url(#hdgClip)"><g data-el="hdgTape">
          ${tape(49, 5, (deg) => {
            const x = deg * 4.2;
            return `<line x1="${x}" y1="556" x2="${x}" y2="${deg % 10 === 0 ? 570 : 564}" class="g-line"/>${
              deg % 10 === 0 ? `<text x="${x}" y="594" class="g-small" text-anchor="middle" data-tick="${deg}">—</text>` : ''
            }`;
          })}
        </g></g>
        <polygon points="500,552 490,538 510,538" class="g-fill"/>
        <text x="500" y="532" class="g-mid" text-anchor="middle" data-el="hdg">000</text>
        <!-- By the compass, as in every aeroplane, or TRU where a compass is
             no use (compass.js). The map is drawn with true north up. -->
        <text x="530" y="532" class="g-label" data-el="hdgRef">MAG</text>
        <!-- Which way you are facing, when it is not the way you are going.
             Without this a head turned forty degrees is indistinguishable
             from an aeroplane that has quietly wandered off its heading. -->
        <text x="616" y="532" class="g-look" data-el="look"></text>
        <!-- The wind, where the heading is, because the two only mean
             anything together: 360/09 beside a heading of 270 is nine knots
             of crosswind from the right and that is the whole story of the
             landing. Blank when the weather is switched off. -->
        <text x="${GLASS_TEXT.windX}" y="532" class="g-label" data-el="wind"></text>
        <!-- Where the destination lies, on the tape that says where the nose
             is pointing: the gap between the two is the turn you still owe. -->
        <g data-el="destBug" class="g-dest is-off">
          <polygon points="0,602 -10,617 10,617"/>
        </g>
        <!-- The runway's own course, hollow, above the tape: the gap between
             it and the filled pointer is how far round the centreline still
             is. When the two sit on each other you are lined up. -->
        <g data-el="courseBug" class="g-course is-off">
          <polygon points="0,538 -9,547 0,556 9,547"/>
        </g>

        <!-- where you are going, and what the aeroplane is set to -->
        <!-- The taxi route, which exists only on the ground and so shares no
             space with anything that matters in the air. -->
        <text x="40" y="440" class="g-taxi" data-el="taxi"></text>
        <text x="40" y="468" class="g-dest-label" data-el="dest"></text>
        <text x="40" y="500" class="g-mid" data-el="power">N1 0%</text>
        <!-- Five rows, and only the first has a neighbour: the wind readout
             begins at x = 330 on its row, so that row holds the short line.
             The one that grows (ground · brake · spoilers) is the last, with
             nothing to its right until the heading tape. See configLines. -->
        <text x="${GLASS_TEXT.left}" y="526" class="g-label" data-el="config">gear · flaps 0</text>
        <text x="${GLASS_TEXT.left}" y="548" class="g-label" data-el="law">assisted</text>
        <text x="200" y="548" class="g-label" data-el="gload">1.0 g</text>
        <text x="${GLASS_TEXT.left}" y="570" class="g-label" data-el="input">keyboard</text>
        <text x="200" y="570" class="g-label" data-el="trim">trim 0</text>
        <text x="${GLASS_TEXT.left}" y="592" class="g-label" data-el="state"></text>
        <text x="500" y="110" class="g-warn" text-anchor="middle" data-el="warn"></text>
        <rect x="300" y="86" width="400" height="34" fill="transparent" data-el="warnHit"/>
        <text x="500" y="86" class="g-mid" text-anchor="middle" data-el="ap"></text>
        <text x="500" y="590" class="g-rate" text-anchor="middle" data-el="rate"></text>
      </svg>

      <div class="fly-touch">
        <!-- The whole right side is the stick: put a thumb down anywhere and
             drag. No permission, no sensor, no keyboard. -->
        <div class="fly-touch__stick" data-el="stickArea">
          <svg viewBox="0 0 400 400" data-el="stickDraw" aria-hidden="true"></svg>
        </div>
        <div class="fly-touch__power">
          <button data-action="thr-up" title="Throttle up">+</button>
          <div class="fly-touch__throttle" data-el="touchThrottle" title="Throttle">
            <i data-el="touchFill"></i>
            <span data-el="touchLever">0%</span>
          </div>
          <button data-action="thr-down" title="Throttle back">−</button>
        </div>
        <div class="fly-touch__keys">
          <button data-action="brakes" data-el="touchBrake">Brake</button>
          <button data-action="gear" data-el="touchGear">Gear</button>
          <button data-action="flaps" data-el="touchFlaps">Flaps</button>
          <button data-action="ap" data-el="touchAp">AP</button>
          <button data-action="tilt" data-el="tiltButton">Tilt</button>
          <button data-action="sound" data-el="touchSound">Sound</button>
        </div>
        <!-- Only worth showing once tilt is actually on. -->
        <p class="fly-touch__status" data-el="tiltStatus"></p>
        <div class="fly-touch__tiltkeys" data-el="tiltKeys">
          <button data-action="centre">Centre</button>
          <button data-action="invert" data-el="invertButton">Nose ⇅</button>
        </div>
      </div>
      <p class="fly-hud__rotate">Turn your device sideways — this simulator flies in landscape.</p>
      <p class="fly-hud__notice" data-el="notice"></p>
      <!--
        The keys and the data credits used to be two lines of 45% white laid
        straight on the scene. Over a forest that reads; over a snowfield, a
        cloud deck or the white no-data of an imagery edge it is invisible,
        and it wrapped under the moving map so the credits appeared to run
        twice. They are one panel now, folded away behind a button that
        carries its own background and so reads over anything. A short credit
        stays on the button, because attribution is a licence condition and
        not a detail — the full list is one click under it, which is how every
        map on the web does this.
      -->
      <div class="fly-hud__foot">
        <button class="fly-hud__legendkey" data-action="legend" aria-expanded="false" data-el="legendButton">
          <span aria-hidden="true">i</span> <span data-el="shortCredit">© IGN, GeoBasis-DE, swisstopo, PDOK, basemap.at and others</span> · keys
        </button>
        <div class="fly-hud__legend" data-el="legend" hidden>
          <h3>Keys</h3>
          <p class="fly-hud__keys">
            <kbd>↑</kbd><kbd>↓</kbd> pitch · <kbd>←</kbd><kbd>→</kbd> roll · <kbd>Q</kbd><kbd>E</kbd> rudder ·
            <kbd>W</kbd><kbd>S</kbd> throttle — keep holding <kbd>S</kbd> against the idle stop on
            the roll-out and the lever goes through into reverse thrust, in the aeroplanes that have
            it · <kbd>[</kbd><kbd>]</kbd> trim · <kbd>G</kbd> gear ·
            <kbd>F</kbd> flaps · <kbd>B</kbd> brakes · <kbd>V</kbd> speedbrake · <kbd>M</kbd> control law ·
            <kbd>P</kbd> autopilot · <kbd>I</kbd> glide path · <kbd>X</kbd> taxi route · <kbd>K</kbd> ATC · <kbd>Y</kbd> call the tower (<kbd>shift</kbd>+<kbd>Y</kbd> another tower) · <kbd>C</kbd> camera (cockpit, chase, top down, free) · <kbd>J</kbd> sound · <kbd>N</kbd> map · <kbd>T</kbd> traffic · <kbd>L</kbd> jump · <kbd>R</kbd> plan ·
            <kbd>shift</kbd>+<kbd>←</kbd><kbd>→</kbd><kbd>↑</kbd><kbd>↓</kbd> glance out of the window, springs back (or drag with the right mouse button); the two LOOK buttons turn the head 45° a click and leave it there ·
            <kbd>space</kbd> pause · <kbd>1</kbd><kbd>2</kbd> time up to 8× ·
            <kbd>click</kbd> the picture to steer with the mouse (towards you lifts the nose), <kbd>Esc</kbd> or an arrow key stops that
          </p>
          <h3>On a touch screen</h3>
          <p class="fly-hud__keys">
            The right half of the screen is the stick: put a thumb down anywhere and drag —
            down lifts the nose, sideways rolls. On the ground the same thumb steers the
            nosewheel, up to taxi speed; faster than that the aeroplane keeps itself straight.
            The strip on the left is the throttle. The green button at the top right is the
            radio: tap it to ask the tower for take-off, or for a landing when you are inbound.
          </p>
          <h3>Where you are going</h3>
          <p class="fly-hud__keys">
            Tap a runway on the map, or open <kbd>R</kbd> Plan and search for one. The
            line to it is drawn from the aeroplane, cyan while you fly it yourself
            and amber once <kbd>P</kbd> has handed it to the autopilot; the bug under
            the compass is the turn you still owe it. A link can carry one:
            <code>?to=EDDL</code>.
          </p>
          <h3>The autopilot</h3>
          <p class="fly-hud__keys">
            The <strong>Autopilot</strong> button opens a panel with three
            numbers on it: a heading, an altitude and a speed. Type one or step
            it, then press HDG, ALT or SPD to hand that axis over — and an axis
            you do not arm stays <em>yours</em>, not level: arm the speed alone
            and you still turn and climb the aeroplane by hand while it holds
            the knots. <kbd>P</kbd> engages all three at what you are doing
            now, <strong>NAV</strong> flies the plan instead, and a firm pull
            on the stick takes back whatever it was holding. Making a plan
            never engages it by itself.
          </p>
          <h3>The glide path</h3>
          <p class="fly-hud__keys">
            Four lamps stand beside the threshold of the runway you are arriving
            at: white above three degrees, red below, so two white and two red is
            the path. On the glass, the dashed <strong>GP</strong> line on the
            pitch ladder is that same three degrees — put the flight path marker
            on it and hold it there — and the diamond beside the altitude tape is
            how far off it you are, on a real ±0.7° scale. There is no ILS in
            this simulator: the paths are geometry to a surveyed threshold, which
            is why they are called glide paths. <kbd>I</kbd> turns the lot off.
          </p>
          <h3>The weather, and which runway</h3>
          <p class="fly-hud__keys">
            The wind, the pressure and the temperature are the real ones, for
            wherever the aeroplane is: the aerodrome's own METAR observation
            where there is a reporting station within about fifty kilometres,
            and a forecast model where there is not — which the panel says,
            because a model over an empty valley is not an observation. The
            wind is in the flight model, not only on the glass: it has a
            boundary layer, so it is weaker at wheel height than at a hundred
            feet, and it gusts between the steady wind and the gust figure.
            Above about three thousand feet over the ground it is the forecast
            model's wind for that height, jet stream included.
            <code>010/11</code> beside the compass is where it is from and how
            hard, as a METAR writes it: the station's on the ground, the wind
            where the aeroplane is once it flies.
          </p>
          <p class="fly-hud__keys">
            <kbd>K</kbd> opens <strong>ATC</strong>: the observation in full,
            then every landing direction at this field with the headwind and
            crosswind it would give you, best first, and the crosswind marked
            against this type's demonstrated figure. Choosing one makes it the
            runway in use — the glide path and the PAPI aim at it, and on the
            ground <kbd>X</kbd> taxis you to it. Before you start, the into-wind
            end is offered by itself, which is the one thing a departure needed
            that it did not have: the taxi route used to go to whichever runway
            the index listed first. <strong>Wind: off</strong> gives back the
            still air this simulator used to have, and
            <strong>Altimeter</strong> switches the subscale between the local
            QNH and standard 1013 — on standard the tape reads pressure
            altitude and is a few hundred feet out on purpose, while the glide
            path still uses the true height. <code>?wind=0</code> in the
            address starts with the weather off.
          </p>
          <h3>Stands and taxiing</h3>
          <p class="fly-hud__keys">
            The start menu will put you on a parking position instead of on the
            runway, facing out, on a stand that fits the aeroplane — the light
            jet gets the small apron and the widebody does not. <kbd>X</kbd>
            then draws the route: to the runway when you are on the apron, to a
            stand when you have just landed on it. The ground layout is
            OpenStreetMap's, asked for when you press the button, so a field
            with nothing mapped says so and starts you on the runway. A link
            can carry it: <code>?from=stand</code>, or
            <code>?gate=D57</code> for one by name.
          </p>
          <p class="fly-hud__keys">
            The <strong>map</strong> draws the aerodrome itself once the taxi
            router has fetched it — runways, taxiways and the stands with
            their names, with your route over the top. Starting at a stand or
            plotting a route opens it big and close in; ⤢ and the wheel do the
            rest. <strong>Top down</strong> is the view for this. It is the real
            scene from straight overhead rather than the corner map, with the
            nose pointing up the screen and the aerodrome turning around it,
            and the wheel zooms between sixty metres and twelve kilometres.
          </p>
          <h3>Data</h3>
          <p class="fly-hud__credit">${attribution}</p>
        </div>
      </div>
    </div>`;

  const el = (name) => root.querySelector(`[data-el="${name}"]`);
  const nodes = {
    glass: root.querySelector('.fly-glass'),
    ladder: el('ladder'),
    lines: el('ladderLines'),
    bankIndex: el('bankIndex'),
    fpv: el('fpv'),
    attitude: el('attitude'),
    speedTape: el('speedTape'),
    altTape: el('altTape'),
    hdgTape: el('hdgTape'),
    vsPointer: el('vsPointer'),
    vref: el('vref'),
    v1: el('v1'),
    vr: el('vr'),
    v2: el('v2'),
    vcard: el('vcard'),
    destBug: el('destBug'),
    courseBug: el('courseBug'),
    glidePath: el('glidePath'),
    gs: el('gs'),
    gsPointer: el('gsPointer'),
    destLabel: el('dest'),
    notice: el('notice'),
    // `text()` looks elements up by name on its own, so most of the glass
    // never needs an entry here. These three do, because they are changed by
    // something other than their text: the N1 figure goes amber, and the lever
    // carries a fill and a limit mark.
    power: el('power'),
    fuelBar: el('fuelBar'),
    leverFill: el('leverFill'),
    leverTrack: el('leverTrack'),
    touchThrottle: el('touchThrottle'),
    leverCap: el('leverCap'),
    leverText: el('leverText'),
    brakeButton: el('brakeButton'),
    trafficButton: el('trafficButton'),
    touchBrake: el('touchBrake'),
    touchGear: el('touchGear'),
    touchFlaps: el('touchFlaps'),
    touchAp: el('touchAp'),
    gearButton: el('gearButton'),
    flapsButton: el('flapsButton'),
    apButton: el('apButton'),
    rateLabel: el('rateLabel'),
    touchFill: el('touchFill'),
    touchLever: el('touchLever'),
    tiltButton: el('tiltButton'),
    invertButton: el('invertButton'),
    tiltKeys: el('tiltKeys'),
    tiltStatus: el('tiltStatus'),
    soundButton: el('soundButton'),
    volume: root.querySelector('[data-volume]'),
    touchSound: el('touchSound'),
    stickDraw: el('stickDraw'),
    qnh: el('qnh'),
  };
  const text = (name, value) => {
    const node = el(name);
    if (node && node.textContent !== value) node.textContent = value;
  };
  const ticks = (parent, format) =>
    [...parent.querySelectorAll('[data-tick]')].map((node) => ({
      node,
      offset: Number(node.dataset.tick),
      format,
    }));
  const speedTicks = ticks(nodes.speedTape);
  const altTicks = ticks(nodes.altTape);
  const hdgTicks = ticks(nodes.hdgTape);
  // The notice line, and a queue in front of it.
  //
  // It used to be one element written straight over: a second notice inside
  // 2.2 s replaced the first, which was then never read by anybody. That is
  // not a rare case — start-up alone says three things (you are flying, the
  // weather, and what happened to Google's tiles), and two of them were
  // being thrown away silently every single time. Found by review, by way of
  // a test that insisted its own message reach the screen.
  //
  // So they are shown in turn. The queue is short and drops its *oldest*
  // waiting line when it is full, because in an aeroplane a stale message is
  // worse than a missing one, and a repeat of what is already showing is not
  // put in at all — a notice called from the frame loop would otherwise
  // build a backlog of its own.
  const WAITING = 4;
  const SHOWN_MS = 2200;
  let noticeTimer = null;
  let showing = null;
  const waiting = [];

  function showNotice() {
    showing = waiting.shift() ?? null;
    if (showing === null) {
      nodes.notice.classList.remove('is-on');
      return;
    }
    nodes.notice.textContent = showing;
    nodes.notice.classList.add('is-on');
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(showNotice, SHOWN_MS);
  }

  return {
    update(a, extra = {}) {
      const pitch = a.pitch * DEG;
      const bank = a.bank * DEG;
      const kias = a.kias ?? 0;
      const altFt = (extra.altFt ?? 0);
      const heading = ((a.heading * DEG) % 360 + 360) % 360;
      // What the compass makes of it. Everything below that is a gap between
      // two directions (the bugs) is worked out in true ones; only what is
      // read as a number goes through this.
      const compass = ((heading - (extra.variation ?? 0)) % 360 + 360) % 360;

      // Horizon and ladder: roll about the aircraft symbol, slide with pitch.
      nodes.ladder.setAttribute(
        'transform',
        `translate(500 310) rotate(${-bank}) translate(0 ${pitch * PITCH_PX})`,
      );
      nodes.bankIndex.setAttribute('transform', `rotate(${-bank})`);

      const marker = flightPathMarker(a);
      nodes.fpv.setAttribute('transform', `translate(${500 + marker.x} ${310 + marker.y})`);

      // Each tape is a fixed ladder of ticks that slides by the remainder and
      // relabels itself, so forty thousand feet needs no more marks than four
      // hundred: the labels move, the geometry does not.
      const speedBase = Math.round(kias / 20) * 20;
      nodes.speedTape.setAttribute('transform', `translate(0 ${310 + (kias - speedBase) * SPEED_PX})`);
      for (const tick of speedTicks) {
        const value = speedBase - tick.offset;
        tick.node.textContent = value >= 0 && value <= 500 ? String(value) : '';
      }
      const altBase = Math.round(altFt / 500) * 500;
      nodes.altTape.setAttribute('transform', `translate(0 ${310 + (altFt - altBase) * ALT_PX})`);
      for (const tick of altTicks) {
        tick.node.textContent = String(altBase - tick.offset);
      }
      const hdgBase = Math.round(compass / 10) * 10;
      nodes.hdgTape.setAttribute('transform', `translate(${500 - (compass - hdgBase) * 4.2} 0)`);
      for (const tick of hdgTicks) {
        const value = (hdgBase + tick.offset + 720) % 360;
        tick.node.textContent = String(value).padStart(3, '0');
      }

      text('ias', String(Math.round(kias)));
      text('mach', (a.mach ?? 0) > 0.4 ? `M ${(a.mach).toFixed(2)}` : '');
      text('alt', String(Math.round(altFt / 10) * 10));
      text('agl', extra.aglFt === null || extra.aglFt === undefined ? '—' : `${Math.round(extra.aglFt)} agl`);
      text('hdgRef', extra.trueNorth ? 'TRU' : 'MAG');
      text('hdg', String(Math.round(compass) % 360).padStart(3, '0'));
      const fpm = ((a.vs ?? 0) / 0.3048) * 60;
      nodes.vsPointer.setAttribute('transform', `translate(0 ${310 - clamp(fpm, -4800, 4800) / 40})`);
      text('vs', `${fpm > 0 ? '+' : ''}${Math.round(fpm / 50) * 50}`);
      // The lever shows where your hand left it; N1 shows what the engines are
      // actually getting. Those are the same number until the overspeed limit
      // steps between them, and then they must not be: a lever drawn from the
      // delivered thrust slides back on its own, which is indistinguishable
      // from an aeroplane taking the throttle out of your hand. So the limit is
      // drawn as a line across the lever, with the N1 figure saying why.
      const n1 = Math.round((a.throttle ?? 0) * 100);
      const limited = Boolean(a.thrustLimited);
      // The engines are being asked for this much power whichever way the jet
      // is pointing, so N1 is N1; what changes is where the thrust goes, and
      // that gets a word of its own rather than a minus sign on a gauge that
      // cannot have one.
      const reversed = (extra.reverse ?? 0) > 0.05;
      text(
        'power',
        `N1 ${n1}%${limited ? ' · VMO LIMIT' : ''}${reversed ? ' · REVERSE' : ''}`,
      );
      nodes.power.classList.toggle('is-limited', limited);
      // The fuel. Everything here comes off the flight model's own tanks, so
      // the simple point-mass model — which has no tanks — shows a dash
      // rather than a plausible-looking zero.
      const left = a.fuelFraction ?? null;
      if (left === null) {
        text('fuel', '—');
        text('fuelTime', '');
        nodes.fuelBar.setAttribute('width', '0');
      } else {
        nodes.fuelBar.setAttribute('width', String(clamp(left, 0, 1) * 120));
        nodes.fuelBar.classList.toggle('is-low', left < 0.2);
        nodes.fuelBar.classList.toggle('is-out', left < 0.08);
        const kg = Math.max(0, a.fuelKg ?? 0);
        text('fuel', kg >= 10000 ? `${(kg / 1000).toFixed(1)} t` : `${Math.round(kg)} kg`);
        // Endurance at the flow of this second, which is the only flow anyone
        // can know: throttled back it reads hours, firewalled it reads what
        // firewalled costs. Below a kilogram an hour there is no sensible
        // answer — engines off, or idling on the stand — so it says nothing.
        const flow = a.fuelFlowKgH ?? 0;
        const pct = `${Math.round(left * 100)}%`;
        text('fuelTime', flow > 1 ? `${pct} · ${endurance(kg / flow)}` : pct);
      }
      // Below idle the lever is in the reverse detent. It is drawn as the same
      // bar filled the same amount, in amber and labelled REV, rather than as
      // a bar that grows downwards: a lever that leaves the bottom of its own
      // track reads as a fault, and this is a selection.
      const lever = Math.round((extra.lever ?? a.throttle ?? 0) * 100);
      const rev = lever < 0;
      const fill = `${Math.abs(lever)}%`;
      const label = rev ? `REV ${Math.abs(lever)}%` : `${lever}%`;
      nodes.leverFill.style.height = fill;
      nodes.leverText.textContent = label;
      nodes.leverTrack.classList.toggle('is-reverse', rev);
      nodes.leverCap.hidden = !limited;
      nodes.leverCap.style.bottom = `${Math.round((a.thrustCap ?? 1) * 100)}%`;
      nodes.touchFill.style.height = fill;
      nodes.touchLever.textContent = label;
      nodes.touchThrottle.classList.toggle('is-reverse', rev);
      nodes.tiltButton.classList.toggle('is-on', Boolean(extra.tilting));
      nodes.invertButton.classList.toggle('is-on', Boolean(extra.pitchInverted));
      nodes.tiltKeys.classList.toggle('is-on', Boolean(extra.tilting));
      if (nodes.volume) nodes.volume.hidden = !extra.sound;
      for (const node of [nodes.soundButton, nodes.touchSound]) {
        node.classList.toggle('is-on', Boolean(extra.sound));
        node.textContent = extra.sound ? 'Sound on' : 'Sound off';
      }
      if (extra.traffic !== undefined) {
        nodes.trafficButton.classList.toggle('is-on', Boolean(extra.traffic));
        nodes.trafficButton.textContent = extra.traffic
          ? `Traffic ${extra.trafficCount ?? 0}`
          : 'Traffic off';
      }
      // Once tilt has been switched on, the facts stay on screen whether it
      // works or not: a count of readings that stays at zero is the answer.
      const status = extra.tiltStatus || (extra.tilting ? extra.tiltDiagnosis ?? '' : '');
      if (nodes.tiltStatus.textContent !== status) nodes.tiltStatus.textContent = status;
      nodes.tiltStatus.classList.toggle('is-on', Boolean(status));
      nodes.tiltStatus.classList.toggle('is-plain', Boolean(extra.tilting) && !extra.tiltStatus);
      // A tick means readings are coming in, not merely that it was switched on.
      nodes.tiltButton.textContent = extra.tiltLive
        ? 'Tilt ✓'
        : status
          ? 'Tilt ✗'
          : 'Tilt';
      // A button that does not say which way it is set is a button you have to
      // guess at, so each one carries its own state.
      nodes.touchBrake.textContent = extra.brakes ? 'Brake ON' : 'Brake off';
      nodes.touchBrake.classList.toggle('is-on', Boolean(extra.brakes));
      nodes.touchGear.textContent = a.gear ? 'Gear DOWN' : 'Gear UP';
      nodes.touchGear.classList.toggle('is-on', Boolean(a.gear));
      nodes.touchFlaps.textContent = `Flaps ${a.flapLabel ?? a.flaps ?? 0}`;
      nodes.touchFlaps.classList.toggle('is-on', (a.flaps ?? 0) > 0);
      const apOn = Boolean(extra.ap) && !extra.ap.startsWith('PAUSED');
      nodes.touchAp.textContent = apOn ? 'AP ON' : 'AP off';
      nodes.touchAp.classList.toggle('is-on', apOn);
      // Where the thumb went down and where it is now.
      const grip = extra.stick;
      nodes.stickDraw.innerHTML = grip
        ? `<circle cx="200" cy="200" r="86" class="g-grip"/>` +
          `<circle cx="${200 + grip.x * 86}" cy="${200 + grip.y * 86}" r="30" class="g-thumb"/>`
        : '';
      nodes.stickDraw.style.opacity = grip ? '1' : '0';
      nodes.brakeButton.classList.toggle('is-on', Boolean(extra.brakes));
      // The button says which it is, not just which colour it is.
      nodes.brakeButton.textContent = extra.brakes ? 'Brake ON' : 'Brake off';
      nodes.gearButton.classList.toggle('is-on', Boolean(a.gear));
      nodes.flapsButton.textContent = `Flaps ${a.flapLabel ?? a.flaps ?? 0}`;
      nodes.flapsButton.classList.toggle('is-on', (a.flaps ?? 0) > 0);
      nodes.apButton.classList.toggle('is-on', Boolean(extra.ap) && !extra.ap.startsWith('PAUSED'));
      const lines = configLines(a, extra);
      text('config', lines.config);
      text('state', lines.state);
      text('trim', `trim ${((extra.trim ?? 0) * 100).toFixed(0)}`);
      text('gload', `${(a.gLoad ?? 1).toFixed(1)} g`);
      text('law', extra.law === 'direct' ? 'direct' : 'assisted');
      text('input', extra.input ?? '');
      text('ap', extra.ap ?? '');
      const lookDeg = Math.round(extra.lookDeg ?? 0);
      text('look', Math.abs(lookDeg) < 2 ? '' : `LOOK ${Math.abs(lookDeg)}° ${lookDeg < 0 ? 'L' : 'R'}`);
      // The wind as a METAR writes it, which is the form every pilot reads
      // without thinking: three digits, two digits, G for the gust.
      const wind = extra.wind ?? null;
      text(
        'wind',
        !wind
          ? ''
          : wind.windKt < 1
            ? 'CALM'
            : `${wind.windDeg === null ? 'VRB' : String(Math.round(wind.windDeg)).padStart(3, '0')}/` +
              `${String(Math.round(wind.windKt)).padStart(2, '0')}` +
              `${wind.gustKt && wind.gustKt > wind.windKt + 1 ? `G${Math.round(wind.gustKt)}` : ''}`,
      );
      text(
        'qnh',
        extra.qnh === null || extra.qnh === undefined
          ? ''
          : extra.baroStd
            ? 'STD 1013'
            : `Q${Math.round(extra.qnh)}`,
      );
      nodes.qnh?.classList.toggle('is-std', Boolean(extra.baroStd));
      // Over eight degrees off the nose the attitude symbology is pointing at
      // something behind the windscreen you are looking through, so it goes
      // down to a tenth rather than lying at full brightness.
      nodes.attitude.style.opacity = Math.abs(lookDeg) > 8 ? '0.1' : '1';
      // The destination: the line reads it out, the bug on the compass shows
      // where it is relative to the nose. Clamped to the ends of the tape, so
      // a target behind you parks the bug at the edge it is nearest rather
      // than disappearing off the glass.
      text('taxi', extra.taxi ?? '');
      text('dest', extra.dest ?? '');
      nodes.destLabel.classList.toggle('is-armed', Boolean(extra.destArmed));
      if (extra.destBearing === null || extra.destBearing === undefined) {
        nodes.destBug.classList.add('is-off');
      } else {
        let off = extra.destBearing - heading;
        while (off > 180) off -= 360;
        while (off < -180) off += 360;
        nodes.destBug.classList.remove('is-off');
        nodes.destBug.classList.toggle('is-armed', Boolean(extra.destArmed));
        nodes.destBug.setAttribute('transform', `translate(${clamp(500 + off * 4.2, 318, 682)} 0)`);
      }
      // Two numbers only when they differ: what you asked for and what the
      // simulation is actually giving you.
      const rate = extra.rate ?? 1;
      const wanted = extra.rateWanted ?? rate;
      nodes.rateLabel.textContent = `${wanted}×`;
      nodes.rateLabel.classList.toggle('is-capped', wanted !== rate);
      text('rate', rate === 1 && wanted === 1 ? '' : wanted === rate ? `${rate}× TIJD` : `${rate}× TIJD · ${wanted}× gevraagd`);

      // The approach. Everything here is geometry — a three degree slope to a
      // surveyed threshold — so it is called a glide path and not an ILS, and
      // it appears only while there is one to fly: inside twenty-five miles,
      // pointing roughly the right way, and not yet past the runway.
      const app = extra.approach;
      const live = Boolean(app?.live);
      nodes.glidePath.classList.toggle('is-off', !live);
      nodes.gs.classList.toggle('is-off', !live);
      nodes.courseBug.classList.toggle('is-off', !live);
      if (live) {
        // Two dots is full scale, which is 0.7 degrees.
        //
        // The diamond points at the path, not at the aeroplane: above the
        // glide path it sits low, because what it is showing you is where the
        // path is from where you are, and the way to it is down. That is the
        // convention on every glideslope indicator ever built and it is worth
        // getting right — a needle that moved the other way would have you
        // flying away from the thing you are trying to join.
        //
        // Past full scale it parks at the end of the scale rather than
        // leaving the glass: it is no longer measuring, only pointing.
        nodes.gsPointer.setAttribute(
          'transform',
          `translate(0 ${310 + clamp(app.gsDots, -2.4, 2.4) * 45})`,
        );
        nodes.gsPointer.classList.toggle('is-parked', Math.abs(app.gsDots) > 2.4);
        let off = app.course - heading;
        while (off > 180) off -= 360;
        while (off < -180) off += 360;
        nodes.courseBug.setAttribute('transform', `translate(${clamp(500 + off * 4.2, 318, 682)} 0)`);
        // How far off the path, in feet, which is the number you can do
        // something with: a dot of glideslope at four miles is a hundred feet
        // and at one mile it is twenty-five. Rounded to tens, because the
        // flight model's altitude moves faster than anyone can read it.
        const dh = Math.round(app.aboveFt / 10) * 10;
        text('app', `GP ${app.runway}`);
        text('appDev', dh === 0 ? '0' : `${dh > 0 ? '+' : '−'}${Math.abs(dh)}`);
      } else {
        text('app', 'GP');
        text('appDev', '');
      }

      // Vref bug on the speed tape, and the warnings that matter close in.
      const vref = extra.vref ?? 0;
      nodes.vref.setAttribute('transform', `translate(0 ${310 + (kias - vref) * SPEED_PX})`);
      // On the take-off it is the three speeds of that instead, each at its
      // place on the tape once the tape gets there, and as numbers above it.
      const go = extra.takeoff ?? null;
      nodes.vref.style.opacity = vref && a.gear && !go ? '1' : '0';
      for (const v of ['v1', 'vr', 'v2']) {
        const y = go ? (kias - go[v]) * SPEED_PX : Infinity;
        // V1 and VR are often one speed: then one mark, with both names.
        const seen = Math.abs(y) <= 138 && !(v === 'v1' && go.vr - go.v1 < 4);
        nodes[v].style.display = seen ? '' : 'none';
        if (seen) nodes[v].setAttribute('transform', `translate(0 ${310 + y})`);
      }
      nodes.vr.lastElementChild.textContent = go && go.vr - go.v1 < 4 ? 'V1 VR' : 'VR';
      text('vcard', go ? `${go.v1} · ${go.vr} · ${go.v2}` : '');
      const warnings = warningsFor(a, extra, limits);
      text('warn', warnings.join(' · '));
      // The invisible rectangle that catches a tap on the warning covers the
      // top of the screen whether or not anything is written there, and it
      // was swallowing clicks meant for the buttons behind it. It only exists
      // while there is a warning to tap.
      nodes.glass.classList.toggle('has-warning', warnings.length > 0);
    },

    /** Lets the warning itself undo what it is warning about. */
    setBrakeRelease(release) {
      const hit = el('warnHit');
      hit.style.cursor = 'pointer';
      hit.addEventListener('click', () => {
        if (el('warn').textContent.includes('BRAKE ON')) release();
      });
    },

    /**
     * The short credit on the button, for when the scene stops being made of
     * what it usually is. In Google mode none of the orthophotos above are
     * drawn and Google's tiles are, and a credit line that names the sources
     * on screen is the whole point of having one.
     */
    credit(line) {
      const slot = el('shortCredit');
      if (slot) slot.textContent = line;
    },

    /** One more source for the list under Data, from a part that is switched on later. */
    attribute(line) {
      root.querySelector('.fly-hud__credit')?.append(` · ${line}`);
    },

    notice(message) {
      if (!message) return;
      const last = waiting.length ? waiting[waiting.length - 1] : showing;
      if (message === last) return;
      waiting.push(message);
      while (waiting.length > WAITING) waiting.shift();
      if (!showing) showNotice();
    },

    setView(mode) {
      root.querySelectorAll('[data-view]').forEach((button) => {
        button.classList.toggle('is-active', button.dataset.view === mode);
      });
      root.querySelector('.fly-glass').classList.toggle('is-outside', mode !== 'cockpit');
    },
  };
}

const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));

/** Hours as a cockpit clock: 1:24. Past ten hours the minutes are noise. */
const endurance = (hours) => {
  if (hours >= 10) return `${Math.round(hours)} h`;
  const minutes = Math.round(hours * 60);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
};
