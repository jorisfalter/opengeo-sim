// The aeroplane you are sitting in.
//
// The cheapest realism there is, and this simulator had none of it: the
// camera sat at the pilot's eye and looked out at nothing but world. A
// viewer reads that in the first second without being able to say why —
// there is no aeroplane around the picture, so the picture is not from an
// aeroplane.
//
// A window frame fixes three things at once. It covers the part of the
// screen where a draped photograph looks worst, which is the near ground at
// the bottom corners. It gives the eye something at a fixed distance to
// judge the rest against, which is most of what makes a scene feel like a
// place rather than a backdrop. And it moves when you turn your head, which
// no amount of terrain detail can imitate.
//
// It is **off by default and on with `?film=`**, deliberately. hud.js says
// in its first line that this is not a PC-24 panel, that the point is to fly
// the valley and look out of the window, and that is a design decision
// somebody made on purpose. Filming is the case where it is wrong, so that
// is the case where the frame appears.
//
// Drawn rather than photographed, for the same reason as everything else
// here: a photograph of a cockpit belongs to whoever took it. These are the
// proportions of a straight-wing business jet's flight deck measured off the
// published cabin drawings — a two-pane windscreen with a centre post, the
// glareshield across the bottom, and the pillars where the structure is.
const NS = 'http://www.w3.org/2000/svg';

// Everything in the viewBox's own units, which are hundredths of the window:
// the shape is cut to the viewport, so it has to be written in proportions.
const SHAPE = {
  // The two panes of the windscreen.
  paneTop: 8,
  paneBottom: 80,
  outer: 3.5,
  // Where the centre post is, and this is the figure that matters most.
  // It is NOT in the middle of the picture: the left seat is about half a
  // metre left of the aeroplane's centreline, so from that seat the post
  // stands to the right of straight ahead. Drawn down the middle it ran
  // through the attitude indicator, which no cockpit does, and read as a
  // bar across the instruments rather than as part of the aeroplane.
  post: 61,
  postHalf: 2.6,
  round: 4,
  // How much the top of the pane is pulled down at the outside corners,
  // which is what makes a windscreen look swept rather than rectangular.
  sweep: 5,
};
// How far the frame slides when the head turns, in viewBox units per radian.
// Measured against itself: enough that turning to look along the wing moves
// the structure visibly, not so much that the panes leave the screen.
const PARALLAX_X = 26;
const PARALLAX_Y = 20;

/**
 * The outline of one pane, as an SVG path.
 *
 * `side` is -1 for the left pane and 1 for the right.
 */
function pane(side) {
  const { paneTop, paneBottom, outer, post, postHalf, round, sweep } = SHAPE;
  const inner = post + side * postHalf;
  const edge = side < 0 ? outer : 100 - outer;
  // Walked from the inner top corner outwards along the top, down the
  // outside, back along the glareshield and up the post.
  const topOut = paneTop + sweep;
  return [
    `M ${inner} ${paneTop}`,
    `L ${edge - side * round} ${topOut}`,
    `Q ${edge} ${topOut} ${edge} ${topOut + round}`,
    `L ${edge} ${paneBottom - round}`,
    `Q ${edge} ${paneBottom} ${edge - side * round} ${paneBottom}`,
    `L ${inner} ${paneBottom}`,
    'Z',
  ].join(' ');
}

export function createWindows(root, { on = false } = {}) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'fly-windows');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');

  const defs = document.createElementNS(NS, 'defs');
  // The structure is not one colour. A flight deck is lit from the window it
  // surrounds, so the frame is lighter where it meets the glass and falls
  // away into the cabin behind.
  const shade = document.createElementNS(NS, 'linearGradient');
  shade.setAttribute('id', 'fly-frame-shade');
  shade.setAttribute('x1', '0');
  shade.setAttribute('y1', '0');
  shade.setAttribute('x2', '0');
  shade.setAttribute('y2', '1');
  for (const [offset, colour] of [[0, '#15171a'], [0.62, '#23262b'], [1, '#0d0e10']]) {
    const stop = document.createElementNS(NS, 'stop');
    stop.setAttribute('offset', String(offset));
    stop.setAttribute('stop-color', colour);
    shade.appendChild(stop);
  }
  defs.appendChild(shade);
  svg.appendChild(defs);

  // One path: the whole viewport with the two panes cut out of it. Even-odd
  // is what makes a hole a hole.
  const frame = document.createElementNS(NS, 'path');
  frame.setAttribute('fill', 'url(#fly-frame-shade)');
  frame.setAttribute('fill-rule', 'evenodd');
  // Drawn larger than the viewport so that sliding it with the head does not
  // uncover a bare edge.
  frame.setAttribute('d', `M -40 -40 H 140 V 140 H -40 Z ${pane(-1)} ${pane(1)}`);
  svg.appendChild(frame);

  // A soft line where the structure meets the glass: in life that is a
  // rubber seal catching the light, and without it the edge is a cut.
  for (const side of [-1, 1]) {
    const seal = document.createElementNS(NS, 'path');
    seal.setAttribute('d', pane(side));
    seal.setAttribute('fill', 'none');
    seal.setAttribute('stroke', '#3c4046');
    seal.setAttribute('stroke-width', '0.5');
    svg.appendChild(seal);
  }

  root.appendChild(svg);
  let enabled = on;
  let shown = null;
  svg.style.display = 'none';

  return {
    get enabled() {
      return enabled;
    },
    /** Whether the frame is on the screen this frame, for the checks in scripts/. */
    get showing() {
      return shown === true;
    },

    toggle(want) {
      enabled = want ?? !enabled;
      return enabled;
    },

    /**
     * @param {boolean} inCockpit  false in chase, top-down and free look,
     *                             where there is no aeroplane around the eye
     * @param {{yaw: number, pitch: number}} look  where the head is pointing
     */
    update(inCockpit, look) {
      const want = enabled && inCockpit;
      if (want !== shown) {
        shown = want;
        svg.style.display = want ? '' : 'none';
      }
      if (!want) return;
      // Turning the head to port brings the structure on the starboard side
      // across, which is the sign of the thing: the frame is fixed to the
      // aeroplane and the eye is not.
      const x = -(look?.yaw ?? 0) * PARALLAX_X;
      const y = (look?.pitch ?? 0) * PARALLAX_Y;
      svg.setAttribute('viewBox', `${x} ${y} 100 100`);
    },

    destroy() {
      svg.remove();
    },
  };
}
