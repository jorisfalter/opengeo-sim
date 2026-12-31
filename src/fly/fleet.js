// Four aeroplanes, and everything that differs between them.
//
// The simulator had one aircraft and said so in about thirty places: the
// rotate speed in a notice, the reference speeds on the glass, VMO and MMO
// inside the overspeed protection, the stick gains in the inner loop, how far
// behind the chase camera sits, how long a runway the dice will roll. None of
// that was wrong — it was simply all written down as literals, which is the
// right way to write the first aeroplane and the wrong way to write the
// second.
//
// So this file is the fleet, and the rule is that no number which would change
// if you swapped the aeroplane may live anywhere else. The payoff is visible
// in the diff that introduced it: adding an A380 touched the flight model, the
// mesh and this table, and almost nothing else. The A320 that came after it
// touched exactly the same three things and nothing at all beyond them, which
// is the rule holding up on its second use.
//
// What is NOT in here is aerodynamics. That lives in public/fdm, in JSBSim's
// own XML, where it belongs; these are the numbers the *viewer* needs to know
// about the aeroplane JSBSim is flying — what to put on the glass, what the
// protections should protect, how hard the keyboard is allowed to pull.

const FT = 0.3048;

export const FLEET = {
  pc24: {
    id: 'pc24',
    name: 'PC-24',
    label: 'PC-24',
    note: 'Light twinjet · 8 t · happy on 850 m, paved or grass',
    // What JSBSim needs: the model name and the files to put in front of it.
    model: 'pc24',
    files: ['aircraft/pc24/pc24.xml', 'engine/fj44.xml', 'engine/direct.xml'],
    engines: 2,
    // Where the centre of gravity rests when the aeroplane is parked, which is
    // what `ic/h-agl-ft` is measured to. Getting this wrong by a metre puts
    // the wheels inside the runway and the gear springs answer with millions
    // of pounds; see settle() in jsbsim.js.
    parkedCg: 1.6,
    // The envelope the assisted law protects. Measured on the airframe: the
    // wing breaks at 15.4 degrees clean and 14.0 with gear and flap.
    vmo: 290,
    mmo: 0.74,
    guardAlpha: 12,
    stallAlpha: 14,
    gUp: 2.4,
    gDown: -0.5,
    // What the stick may ask for, and how fast.
    pitchRate: 7,
    rollRate: 45,
    trimRate: 10,
    pitchRange: [-15, 20],
    bankLimit: 67,
    // The inner loop that holds the commanded attitude.
    gains: { pitch: 2.6, pitchRate: 0.9, roll: 1.6, rollRate: 0.5, trim: 0.9 },
    // Where the elevator stops being an attitude loop and becomes a stick,
    // because the gear is holding the attitude instead of the air: rotate
    // speed, and the band either side of it over which the loop fades in.
    rotateKias: 95,
    rotateFade: 20,
    // The autopilot keeps a margin under the airframe's own limits, and will
    // not fly slower than this in each flap setting.
    apVmo: 282,
    apMmo: 0.72,
    apFloor: [140, 110, 110],
    // The highest the autopilot's altitude box will take, and the service
    // ceiling is the honest number for it: 45,000 ft, which is where the
    // PC-24 is certified to and where this box used to stop for everybody.
    apCeiling: 45000,
    // How fast the autopilot is willing to climb and descend, in metres a
    // second. 18 is 3,540 fpm, which a light jet does at low level and
    // nothing like at FL400 — the aeroplane runs out of thrust long before
    // the autopilot runs out of permission, and that is the right way round.
    // This used to be 12 for every aircraft in the fleet, written into
    // jsbsim.js, which is why every climb was a flat 2,360 fpm.
    apClimb: 18,
    apSink: 10,
    apBank: 35,
    // How high over the threshold the autopilot starts the flare.
    flareAgl: 9,
    // Reference speeds by flap notch, for the tape, and what each notch is
    // called on the glass.
    vref: [150, 125, 110],
    flapDeg: [0, 15, 33],
    flapNames: ['0', '1', '2'],
    // The limits that stop you tearing something off: VLE with the gear out,
    // VLO while it is travelling, and VFE per notch of flap. Published PC-24
    // figures — gear 250 extended, 200 to retract; flap 15 at 200, flap 33
    // at 175. The first entry is the clean wing, which has no flap limit.
    vle: 250,
    vlo: 200,
    vfe: [null, 200, 175],
    // Which engines have a thrust reverser, by index. This one has none: the
    // PC-24 stops on its wheel brakes and its lift dump, and that is already
    // in the landing roll above. An empty list is what makes the throttle
    // refuse to go below idle in this aeroplane rather than quietly do
    // nothing when it does.
    reverserEngines: [],
    // The shortest runway the start menu's dice will offer. The book asks
    // 893 m at full weight; at the 7 t flown here the model leaves the ground
    // after some 400 m of grass and stops in 570, so Bovec's 850 is enough.
    minRunwayFt: 2750,
    // Built for grass, gravel and snow, and the only one here that is.
    unpaved: true,
    // The stand spacing this aeroplane wants, in metres, when it is put on a
    // parking position instead of on the runway. A row of stands is pitched
    // at the span it holds plus a clearance; 17.0 m of span wants a little
    // over twenty. See measureStands() in ground.js for where the number is
    // compared against, and why it is the only thing OpenStreetMap will tell
    // you about how big a stand is.
    standPitchM: 20,
    // Tip to tip, for the stand a taxi route ends on: taxiStand() in ground.js.
    spanM: 17.0,
    // The crosswind the manufacturer has demonstrated, in knots. It is not a
    // structural limit and nothing here enforces it: it is the figure the ATC
    // panel marks a runway against, so that "22 knots across" means something
    // in a PC-24 and something else in an A380.
    crosswindKt: 25,
    // The camera that rides behind it, and the pilot's eye in the cockpit
    // view, both in the aeroplane's own frame: metres forward and up from the
    // centre of gravity.
    chase: { back: 62, up: 11, ahead: 260, follow: 2.8 },
    eye: { forward: 0, up: 1.1 },
    shape: 'pc24',
    // What it sounds like. The numbers are the engine's, not a mixing desk's:
    // see the note at the top of sound.js.
    voice: {
      core: 42,
      coreLow: 320,
      coreGain: [0.22, 0.55],
      whine: [900, 2600],
      whineQ: 9,
      whineGain: [0.04, 0.30],
      air: [420, 1500],
      airGain: 0.55,
      roll: 150,
      // Small wheels on short legs: the clatter sits high.
      rattle: [340, 1000],
      beat: 0,
    },
    title: 'PC-24 · free flight',
  },

  a320: {
    id: 'a320',
    // Whose radio altimeter is talking: "minimum" and "retard". See callouts.js.
    callouts: 'airbus',
    name: 'A320',
    // Lands itself: LAND, FLARE and ROLL OUT, when it is set up for it. descent.js.
    autoland: true,
    label: 'A320',
    note: 'Narrowbody · 68 t · wants 2,000 m',
    model: 'a320',
    files: ['aircraft/a320/a320.xml', 'engine/cfm56.xml', 'engine/direct.xml'],
    engines: 2,
    // 3.51 m, measured by letting the model settle on its own gear with the
    // brakes on and reading `agl` back, the same way the A380's 5.8 m was
    // measured. On this aeroplane the number is unforgiving in both
    // directions: the engines hang 1.67 m under the centreline with a 1.18 m
    // nacelle radius, so half a metre too low buries the fan and half a metre
    // too high has it hovering.
    parkedCg: 3.51,
    vmo: 350,
    mmo: 0.82,
    // Measured in scripts/test-fdm.mjs: the wing breaks at 15.4 degrees clean
    // and 15.9 in the landing configuration, so the guard sits at 12 as it
    // does on the other two.
    guardAlpha: 12,
    stallAlpha: 15,
    // Airbus normal law: 2.5 g up, 1 g down clean.
    gUp: 2.5,
    gDown: -1.0,
    // Between the two, and closer to the light jet than the mass suggests. A
    // narrowbody's roll inertia is a twentieth of a widebody's and its span
    // is less than half, so it answers the aileron in about two seconds
    // rather than four.
    pitchRate: 5,
    rollRate: 25,
    trimRate: 7,
    pitchRange: [-15, 20],
    bankLimit: 45,
    gains: { pitch: 2.0, pitchRate: 1.2, roll: 1.2, rollRate: 0.7, trim: 0.7 },
    rotateKias: 140,
    rotateFade: 25,
    apVmo: 340,
    apMmo: 0.80,
    apFloor: [190, 165, 150, 138, 127],
    // Maximum certified altitude, FL390.
    apCeiling: 39000,
    // 2,360 fpm up and 2,000 down: an airliner's numbers, and the ones the
    // whole fleet used to be given.
    apClimb: 12,
    apSink: 10,
    apBank: 30,
    flareAgl: 12,
    // Five lever positions, as the real one has: 0, 1, 2, 3 and FULL. The
    // angles are ten degrees apart for the same arithmetic reason the A380's
    // are nine — see the Flaps channel in a320.xml.
    //
    // Reference speeds are 1.23 x the one-g stall at each setting, worked out
    // from the lift curve in a320.xml and checked at both ends against the
    // flight model itself: CLmax runs 1.45, 1.91, 2.37, 2.83, 3.29 and the
    // stall 152, 132, 119, 109, 101 knots at 68 tonnes. The script measures
    // 152 clean and 98 with everything out.
    vref: [187, 162, 146, 134, 122],
    flapDeg: [0, 10, 20, 30, 40],
    flapNames: ['0', '1', '2', '3', 'FULL'],
    // A320: gear 280 extended, 250 to retract; flap 1 at 230, 2 at 200,
    // 3 at 185, FULL at 177.
    vle: 280,
    vlo: 250,
    vfe: [null, 230, 200, 185, 177],
    // 2,000 m. The measured take-off distance to screen height at 68 tonnes
    // Both engines, which is what a twin does.
    reverserEngines: [0, 1],
    // is 1,817 m and the landing roll 848 m, so this is the take-off that
    // sets the figure, with a little in hand. It is also the number that
    // makes this aeroplane the useful one: 2,000 m of hard runway is what an
    // airport with a terminal has, and there are eight times as many of those
    // in the index as there are A380 fields.
    minRunwayFt: 6560,
    // 35.8 m of span, so a code C stand: 34 m of pitch, which is what the
    // measurement finds at Nice, Rotterdam and Schiphol's D pier.
    standPitchM: 34,
    spanM: 35.8,
    crosswindKt: 38,
    // Half the A380's camera distance for an aeroplane half the length.
    chase: { back: 110, up: 24, ahead: 420, follow: 2.5 },
    // The flight deck is 13 m ahead of the centre of gravity and a metre
    // above it, which is 4.5 m over the runway — the published eye height,
    // and the third check on the gear length in a320.xml.
    eye: { forward: 13, up: 1.0 },
    shape: 'a320',
    // A CFM56 sits between the other two engines in every dimension that
    // makes a sound: a 1.73 m fan against the Trent's 2.95 and the FJ44's
    // 1.28, turning at about 5,000 rpm against 2,700 and 16,000. So the core
    // rumble is an octave above the widebody's and the blade whine lands near
    // 1.5 kHz. The beat is slight — two spools, not four, and they are close
    // enough in size to throb slowly rather than to chord.
    voice: {
      core: 32,
      coreLow: 240,
      coreGain: [0.26, 0.58],
      whine: [620, 1700],
      whineQ: 7,
      whineGain: [0.05, 0.26],
      air: [360, 1300],
      airGain: 0.58,
      roll: 120,
      rattle: [260, 760],
      beat: 0.25,
    },
    title: 'A320 · free flight',
  },

  a380: {
    id: 'a380',
    // Whose radio altimeter is talking: "minimum" and "retard". See callouts.js.
    callouts: 'airbus',
    name: 'A380',
    // Lands itself, as the A320 does. descent.js.
    autoland: true,
    // How fast it closes on the centreline on final, per second of the metres
    // it is off: gentler than the others' 0.05, because these wings take
    // their time. At 0.05 with twenty knots across it weaved twenty metres
    // either side all the way down and was 17.5 m off when the wheels came
    // on; at 0.03, 1.3 m (scripts/test-descent.mjs a380 base).
    apTrack: 0.03,
    // And the flare begins six seconds of its sink above the runway where the
    // others take five: 450 tonnes answer the elevator later. At five it met
    // the runway at 330 to 520 fpm, at six at 77 to 205 (test-descent.mjs
    // a380 autoland: calm, wind on the nose, wind behind, a notch less flap).
    apFlare: 6,
    // And it straightens the nose for the runway with two metres under the
    // wheels where the others take three: it floats longer down there, and
    // the drift that a straight nose leaves had longer to work. 20 kt across:
    // 7.8 m from the centreline on the roll from three metres, 6.9 from two;
    // 15 kt from the other side 9.5 and 8.0 (test-descent.mjs a380 base,
    // a380 autoland). Lower still and at ten frames a second the wheels are
    // on before the nose is round.
    apDecrab: 2,
    label: 'A380',
    note: 'Widebody · 450 t · wants 3,000 m',
    model: 'a380',
    files: ['aircraft/a380/a380.xml', 'engine/trent900.xml', 'engine/direct.xml'],
    engines: 4,
    // 5.8 m, measured by letting the model settle on its own gear and
    // reading `agl` back: see the note on the legs in a380.xml. Half a metre
    // out here is an aeroplane whose engines are underground.
    parkedCg: 5.8,
    vmo: 340,
    mmo: 0.89,
    // Measured in scripts/test-fdm.mjs: the wing breaks at 15.3 degrees clean
    // and 15.5 in the landing configuration, so the guard sits at 12.
    guardAlpha: 12,
    stallAlpha: 14,
    gUp: 2.3,
    gDown: -0.4,
    // Half the PC-24's pitch rate and a third of its roll rate, and that is
    // the aeroplane, not a limiter: 36 million slug-feet-squared of pitch
    // inertia and a 260-foot span do not answer any faster. Asking a widebody
    // for 45 degrees a second of roll gets you full aileron and 12 degrees a
    // second, which feels exactly like a broken simulator.
    pitchRate: 3.5,
    rollRate: 14,
    trimRate: 5,
    pitchRange: [-12, 18],
    bankLimit: 35,
    // Lower proportional gain, higher rate damping. Eleven times less pitch
    // acceleration per degree of elevator than the PC-24 means a loop tuned
    // for the light jet saturates the surface and then overshoots on the way
    // back; the rate term is what stops that.
    gains: { pitch: 1.5, pitchRate: 1.8, roll: 0.9, rollRate: 0.9, trim: 0.5 },
    rotateKias: 150,
    rotateFade: 30,
    apVmo: 330,
    apMmo: 0.86,
    apFloor: [200, 180, 166, 155, 146],
    // FL430, and the aeroplane only gets there light and late in a sector.
    apCeiling: 43000,
    // Heavy, and it climbs like it: about 2,000 fpm off a long sector's
    // take-off weight, and a descent kept gentle because there are five
    // hundred people in the back.
    apClimb: 10,
    apSink: 8,
    apBank: 25,
    // Twice the PC-24's: the main wheels are seven metres below the pilot and
    // the aeroplane takes four seconds to change its mind about anything.
    flareAgl: 18,
    // Five positions, not three, because the real lever has five: 0, 1, 2, 3
    // and FULL. Two notches is enough aeroplane for a light jet, where the
    // choice is take-off or landing; a widebody is configured in stages down
    // the approach and collapsing that into one step throws away the thing
    // that makes flying one feel like flying one.
    //
    // The angles are nine degrees apart because JSBSim's kinematic component
    // commands a fraction of the last detent rather than a detent index: the
    // lever sends notch/4, and 4 x 9 = 36 makes the two agree exactly. The
    // detents themselves only set how fast it travels between them, 22
    // seconds end to end.
    //
    // Reference speeds are 1.3 x the one-g stall at each setting, worked out
    // from the lift curve in a380.xml: CLmax runs 1.26, 1.57, 1.87, 2.18,
    // 2.48 and the stall 160, 144, 131, 122, 114 knots at 450 tonnes.
    vref: [208, 187, 171, 158, 148],
    flapDeg: [0, 9, 18, 27, 36],
    flapNames: ['0', '1', '2', '3', 'FULL'],
    // A380: gear 250 extended, 220 to retract; flap 1 at 263, 2 at 222,
    // 3 at 196, FULL at 182.
    vle: 250,
    vlo: 220,
    vfe: [null, 263, 222, 196, 182],
    // The inboard pair only, 2 and 3, which is the real aeroplane: the outer
    // engines on an A380 have no reverser at all, because they hang far
    // enough outboard that their efflux would be blowing off the runway and
    // picking up whatever is beside it. So half the engines give reverse and
    // the other half are at idle, and the asymmetry is symmetric.
    reverserEngines: [1, 2],
    // 2,990 m. The measured take-off distance to screen height at 450 tonnes
    // is 2,756 m and the landing roll 862 m, so this is the take-off that
    // sets the figure, with a couple of hundred metres in hand. Anything
    // shorter and the dice would be rolling for a crash.
    minRunwayFt: 9800,
    // 79.75 m of span, which is code F and the reason the stand has to be
    // chosen rather than taken: 68 m of pitch picks out Schiphol's E and S
    // stands and refuses every light-aircraft apron in the index.
    standPitchM: 68,
    spanM: 79.75,
    crosswindKt: 35,
    // Further back, higher, and looking further ahead, because the aeroplane
    // is four times as long and the camera has to contain it.
    chase: { back: 180, up: 42, ahead: 600, follow: 2.2 },
    // The flight deck is 28 m ahead of the centre of gravity and 1.2 m above
    // it, which is 7.0 m over the runway. On a widebody that fore-and-aft
    // offset is not a detail: it is why the nose wheel goes somewhere other
    // than where you are looking, and why the runway seems to arrive from
    // underneath on the flare.
    eye: { forward: 28, up: 1.2 },
    shape: 'a380',
    // A Trent 900 does not sound like a small FJ44 played louder. Its fan is
    // 2.95 m across and turns at about 2,700 rpm against the FJ44's 16,000,
    // so every tone in the engine lands an octave and a half lower: the
    // fundamental is a rumble you feel more than hear, and the blade-passing
    // whine sits near 1 kHz instead of 5. The beat is the giveaway that there
    // are four of them — no two spools run at exactly the same speed, so the
    // sum of them throbs slowly, which is the sound of a widebody taxiing
    // past and of nothing else.
    voice: {
      core: 24,
      coreLow: 180,
      coreGain: [0.30, 0.62],
      whine: [420, 1100],
      whineQ: 5,
      whineGain: [0.05, 0.22],
      air: [300, 1100],
      airGain: 0.62,
      roll: 90,
      // Twenty-two wheels on five legs, two storeys down.
      rattle: [170, 520],
      beat: 0.6,
    },
    title: 'A380 · free flight',
  },
  concorde: {
    id: 'concorde',
    name: 'Concorde',
    label: 'Concorde',
    note: 'Supersonic delta · 160 t · M2.0 · wants 3,000 m',
    model: 'concorde',
    files: ['aircraft/concorde/concorde.xml', 'engine/olympus593.xml', 'engine/direct.xml'],
    engines: 4,
    // 3.2 m, measured by letting the model settle on its own gear and reading
    // `agl` back, as with the others.
    parkedCg: 3.2,
    // The published limits: 530 KIAS and M2.04. Those are not two ways of
    // saying one thing here — 530 knots indicated is the limit low down and
    // M2.04 is the limit high up, and the crossover is around 43,000 ft,
    // which is most of the way up the climb.
    vmo: 530,
    mmo: 2.04,
    // A slender delta does not break at fifteen degrees. The lift curve in
    // concorde.xml runs to a peak at thirty, and what sets the limit instead
    // is the operating one: Concorde's incidence limit on approach was about
    // 16.5 degrees, and the guard sits below it.
    guardAlpha: 15,
    stallAlpha: 25,
    gUp: 2.5,
    gDown: -0.5,
    // It rolls like something much smaller than its length — 84 feet of span
    // is a tenth of the A380's roll inertia — and pitches like something
    // bigger, which is the delta: 9.5 million slug-feet-squared on a short
    // elevon arm.
    pitchRate: 4.5,
    rollRate: 22,
    trimRate: 6,
    pitchRange: [-12, 20],
    bankLimit: 40,
    gains: { pitch: 1.8, pitchRate: 1.5, roll: 1.1, rollRate: 0.7, trim: 0.6 },
    // Rotation is at 195 KIAS and the aeroplane leaves the ground at about
    // 220, nose up eleven degrees — which is the attitude the published
    // take-off profile has, and the reason the nose droops.
    rotateKias: 195,
    rotateFade: 35,
    apVmo: 510,
    apMmo: 2.0,
    apFloor: [250],
    // Said once on the way up, because the aeroplane will not say it itself:
    // the climb is flown on speed and the height follows. Hold the nose up at
    // 190 knots instead and it stops at FL320 at full power.
    climbNote: 'Climb on speed: 400 kt, then 530 — M2 and FL500 come with it',
    // 60,000 ft, and this is the one that makes the box worth having: the
    // Concorde climb-cruises from about FL500 to FL590 as it burns off
    // fuel, so an autopilot that stops at 45,000 cannot fly the aeroplane
    // to its own cruise altitude.
    apCeiling: 60000,
    // 25 m/s is 4,900 fpm, and the Concorde has it: the flight model measures
    // 3,559 fpm at 1,000 ft and 7,814 at 10,000, where it is accelerating
    // through the transonic drag rise with four Olympus at full power. The
    // old 12 m/s ceiling held it to 2,360 fpm from the runway to FL500 —
    // twenty minutes of climbing at a third of what the aeroplane had in it.
    apClimb: 25,
    apSink: 12,
    apBank: 25,
    flareAgl: 14,
    // And no speedbrake either: no spoilers, no airbrakes, no lift dump. The
    // whole trailing edge is elevon and the wing is the fuel system, so there
    // is nowhere to put one — and a delta does not need one, because the
    // vortex drag that holds it up at low speed is the airbrake. What slows
    // it on the ground is the wheel brakes and the four buckets.
    speedbrake: false,
    // There are no flaps, so there is one reference speed: 1.3 times the
    // one-g stall at the landing weight, which on the lift curve in
    // concorde.xml is 162 knots at 111 tonnes — the published approach
    // speed, which is where that curve was checked.
    vref: [190],
    flapDeg: [0],
    flapNames: ['none'],
    vle: 270,
    vlo: 250,
    vfe: [null],
    // All four, with buckets rather than a cowl: the same doors that shape
    // the nozzle in supersonic cruise close behind the jet on the ground.
    reverserEngines: [0, 1, 2, 3],
    // 3,050 m, and that is not a comfort margin — it is measured. The
    // take-off run at 160 tonnes is 1,507 m to rotation and 2,979 m to screen
    // height, which is why Concorde flew from the handful of aerodromes it
    // did: an aeroplane with no flaps that leaves the ground at 240 knots
    // needs most of Heathrow's 09R.
    minRunwayFt: 10000,
    // 25.6 m of span, which is code C — narrower than an A320. A stand that
    // takes a 737 takes a Concorde, which is how it worked at Heathrow.
    standPitchM: 30,
    spanM: 25.6,
    crosswindKt: 25,
    chase: { back: 150, up: 30, ahead: 520, follow: 2.4 },
    // The flight deck is 25 m ahead of the centre of gravity and two metres
    // above it. That offset is larger, proportionally, than on any other
    // aeroplane here, and it is why landing one is described the way it is:
    // at fourteen degrees nose-up the pilot's eye is seven metres above the
    // wheels and well in front of them.
    eye: { forward: 25, up: 2.0 },
    shape: 'concorde',
    // Four turbojets, which is a different noise from four turbofans: there
    // is no fan, so there is no blade-passing whine an octave down — it is
    // all core and all jet, a hard roar with the compressor's own whistle
    // high up in it. The beat is there because there are four spools, as on
    // the A380, and faster because they turn faster.
    voice: {
      core: 34,
      coreLow: 240,
      coreGain: [0.34, 0.78],
      whine: [1600, 4200],
      whineQ: 7,
      whineGain: [0.06, 0.26],
      air: [500, 2200],
      airGain: 0.70,
      roll: 110,
      rattle: [300, 860],
      beat: 0.9,
    },
    title: 'Concorde · free flight',
  },
};

export const DEFAULT_TYPE = 'pc24';

/** The aeroplane a URL or a menu asked for, or the PC-24 if it asked for nonsense. */
export function typeFor(id) {
  const key = String(id ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return FLEET[key] ?? FLEET[DEFAULT_TYPE];
}

/** Reference speed for the flap setting the aeroplane is actually in. */
export const vrefFor = (type, flaps) => type.vref[Math.min(type.vref.length - 1, flaps | 0)];

/** The autopilot's slowest allowed speed in this configuration. */
export const floorFor = (type, flaps, gear) =>
  type.apFloor[Math.min(type.apFloor.length - 1, flaps | 0)] * (gear ? 1 : 1.05);

/** Where the cockpit eye sits, in metres above the ground, parked. */
export const eyeHeight = (type) => type.parkedCg + type.eye.up;

export const feetOf = (metres) => metres / FT;
