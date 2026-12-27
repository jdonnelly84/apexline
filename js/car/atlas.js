// Livery atlas layout, in pixels on a 2048 square. Shared by the mesh UVs (shape.js) and the painter (livery.js).
export const A = 2048;
export const R = {
  body: { x: 8, y: 8, w: 1960, h: 760, s: 400, z0: -2.6 },      // unwrapped tub + engine cover; centre line at y+380
  podL: { x: 8, y: 780, w: 880, h: 400, s: 400, z0: -.2 }, podR: { x: 900, y: 780, w: 880, h: 400, s: 400, z0: -.2 },
  rwepL: { x: 8, y: 1190, w: 240, h: 256, s: 400 }, rwepR: { x: 262, y: 1190, w: 240, h: 256, s: 400 },
  fwepL: { x: 516, y: 1190, w: 230, h: 120, s: 400 }, fwepR: { x: 516, y: 1322, w: 230, h: 120, s: 400 },
  finL: { x: 760, y: 1190, w: 480, h: 128, s: 400 }, finR: { x: 760, y: 1328, w: 480, h: 128, s: 400 },
  rwFlapLo: { x: 1254, y: 1190, w: 640, h: 130 }, rwFlapUp: { x: 1254, y: 1332, w: 640, h: 130 }, rwMain: { x: 1254, y: 1474, w: 640, h: 150 },
  fwMain: { x: 8, y: 1490, w: 920, h: 140 }, fwF1: { x: 8, y: 1642, w: 920, h: 90 }, fwF2: { x: 8, y: 1744, w: 920, h: 90 },
  helmet: { x: 940, y: 1650, w: 640, h: 320 }, side: { x: 8, y: 1850, w: 920, h: 90 }, cover: { x: 1600, y: 1730, w: 280, h: 280 },
  sw: { x: 1600, y: 1650, w: 60, h: 60 } // swatches: 0 primary 1 secondary 2 accent 3 white 4 near-black
};
const c = (v, a, b) => v < a ? a : v > b ? b : v, px = (x, y) => [x / A, y / A];
export const UV = {
  body: (z, arc, side) => px(R.body.x + (z - R.body.z0) * 400, R.body.y + 380 - side * c(arc * 400, 0, 376)), // side +1 = right
  podL: (z, arc) => px(R.podL.x + (z + .2) * 400, R.podL.y + 2 + c(arc * 400, 0, 396)),
  podR: (z, arc) => px(R.podR.x + R.podR.w - (z + .2) * 400, R.podR.y + 2 + c(arc * 400, 0, 396)),
  rect: (r, u, v) => px(r.x + 2 + c(u, 0, 1) * (r.w - 4), r.y + 2 + c(v, 0, 1) * (r.h - 4)),
  sw: i => px(R.sw.x + i * 70 + 30, R.sw.y + 30)
};
