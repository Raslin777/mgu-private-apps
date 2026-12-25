'use strict';

// Finds the letters around a pixel, for the shaders that draw a line of text.
//
// The cluster compiles each shader inside its render loop, and a watchdog
// restarts the cluster and the HUD when one pass takes 1.2 seconds. A loop over
// the 32 letters of a line comes to 32 texture reads once a compiler unrolls it,
// the most costly shader of nearly every theme. In 0.19.1 the loop also ended per
// pixel, which more than doubled that. So there is no loop and no branch here.
//
// layoutLine gives the visible letters first, their centers rising, and pads with
// a code of -1. Letters stand side by side, so the one that covers a pixel is the
// last with its center at or before it, or the next. `seen` is 1 for each letter
// at or before the pixel, so it falls from 1 to 0 once, between those two.
const BLOCKS = 8;
const each = (line) => Array.from({ length: BLOCKS }, (_, i) => line(i)).join('');

const LETTERS =
  `uniform vec4 u_text[${BLOCKS}];
uniform vec4 u_x[${BLOCKS}];
vec4 seen(vec4 code, vec4 cx, float x) { return step(0.0, code) * step(cx, vec4(x)); }
// Code and center of the letter before x, then of the one after. A code of -1: none.
vec4 lettersAt(float x) {
${each((i) => `  vec4 s${i} = seen(u_text[${i}], u_x[${i}], x);\n`)}  vec4 sum = vec4(0.0), one = vec4(1.0), l, r;
${each((i) => `  l = s${i} - vec4(s${i}.yzw, ${i + 1 < BLOCKS ? `s${i + 1}.x` : '0.0'});
  r = vec4(${i ? `s${i - 1}.w` : '1.0'}, s${i}.xyz) - s${i};
  sum += vec4(dot(l, u_text[${i}] + one), dot(l, u_x[${i}]), dot(r, u_text[${i}] + one), dot(r, u_x[${i}]));
`)}  return sum - vec4(1.0, 0.0, 1.0, 0.0);
}
`;

module.exports = { LETTERS };
