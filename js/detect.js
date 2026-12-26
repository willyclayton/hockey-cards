// Finds trading cards in a photo, entirely on-device.
// Input is a small ImageData ({data,width,height}, ~480px on the long side).
// Output is a list of quads [[x,y]x4] in that image's pixels, ordered
// top-left, top-right, bottom-right, bottom-left, in reading order.

const CARD = 2.5 / 3.5;

const median = a => { const s = Float32Array.from(a).sort(); return s.length ? s[s.length >> 1] : 0 };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function otsu(vals) {
  const h = new Uint32Array(256); for (const v of vals) h[v]++;
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * h[i];
  let wB = 0, sB = 0, best = 0, thr = 0;
  for (let i = 0; i < 256; i++) {
    wB += h[i]; if (!wB) continue; const wF = vals.length - wB; if (!wF) break;
    sB += i * h[i]; const d = sB / wB - (sum - sB) / wF, v = wB * wF * d * d;
    if (v > best) { best = v; thr = i }
  }
  return thr;
}

// Pixels that differ from the photo's background (the colour around its edge).
// Returns null when the edge isn't one plain colour, e.g. the cards fill the frame.
function foreground({ data, width: W, height: H }) {
  const m = Math.max(2, Math.round(Math.min(W, H) * .03)), ring = [[], [], []];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (x >= m && x < W - m && y >= m && y < H - m) { x = W - m - 1; continue }
    const i = (y * W + x) * 4; for (let k = 0; k < 3; k++) ring[k].push(data[i + k]);
  }
  const bg = ring.map(median);
  const spread = Math.max(...ring.map((r, k) => median(r.map(v => Math.abs(v - bg[k])))));
  if (spread > 22) return null;
  const d = new Uint8Array(W * H);
  for (let p = 0, i = 0; p < W * H; p++, i += 4)
    d[p] = Math.min(255, Math.max(Math.abs(data[i] - bg[0]), Math.abs(data[i + 1] - bg[1]), Math.abs(data[i + 2] - bg[2])));
  const t = Math.max(22, Math.min(otsu(d), 70)), mask = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) mask[p] = d[p] > t ? 1 : 0;
  return mask;
}

function hull(pts) {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length > 1 && cross(lo.at(-2), lo.at(-1), p) <= 0) lo.pop(); lo.push(p) }
  for (const p of pts.reverse()) { while (up.length > 1 && cross(up.at(-2), up.at(-1), p) <= 0) up.pop(); up.push(p) }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
const area = p => Math.abs(p.reduce((a, q, i) => { const r = p[(i + 1) % p.length]; return a + q[0] * r[1] - r[0] * q[1] }, 0)) / 2;

// Smallest rotated rectangle around a convex hull, then each corner pulled
// to the nearest hull point so mild perspective is kept.
function quadOf(h) {
  let best = null;
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length], L = dist(a, b); if (L < 1e-6) continue;
    const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const p of h) { const s = p[0] * ux + p[1] * uy, t = -p[0] * uy + p[1] * ux; x0 = Math.min(x0, s); x1 = Math.max(x1, s); y0 = Math.min(y0, t); y1 = Math.max(y1, t) }
    const A = (x1 - x0) * (y1 - y0);
    if (!best || A < best.A) best = { A, c: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([s, t]) => [s * ux - t * uy, s * uy + t * ux]) };
  }
  if (!best) return null;
  const q = best.c.map(c => h.reduce((m, p) => dist(p, c) < dist(m, c) ? p : m, h[0]));
  return { quad: order(q), rectArea: best.A };
}

// Top-left first, then clockwise as seen in the photo.
export function order(q) {
  const cx = q.reduce((a, p) => a + p[0], 0) / 4, cy = q.reduce((a, p) => a + p[1], 0) / 4;
  const s = [...q].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  let k = 0; s.forEach((p, i) => { if (p[0] + p[1] < s[k][0] + s[k][1]) k = i });
  return [0, 1, 2, 3].map(i => s[(k + i) % 4]);
}
const size = q => [(dist(q[0], q[1]) + dist(q[3], q[2])) / 2, (dist(q[0], q[3]) + dist(q[1], q[2])) / 2];

function blobs(mask, W, H) {
  const lab = new Int32Array(W * H), out = [], stack = new Int32Array(W * H);
  for (let s = 0; s < W * H; s++) {
    if (!mask[s] || lab[s]) continue;
    let n = 0, top = 0; const edge = []; stack[top++] = s; lab[s] = out.length + 1;
    while (top) {
      const p = stack[--top], x = p % W, y = (p / W) | 0; n++; let rim = x == 0 || y == 0 || x == W - 1 || y == H - 1;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const r = Y * W + X; if (!mask[r]) { rim = true; continue } if (!lab[r]) { lab[r] = out.length + 1; stack[top++] = r }
      }
      if (rim) edge.push([x, y]);
    }
    out.push({ n, edge });
  }
  return out;
}

// Point inside a quad at fractions (u,v) of its width and height.
export const at = (q, u, v) => {
  const t = [q[0][0] + (q[1][0] - q[0][0]) * u, q[0][1] + (q[1][1] - q[0][1]) * u], b = [q[3][0] + (q[2][0] - q[3][0]) * u, q[3][1] + (q[2][1] - q[3][1]) * u];
  return [t[0] + (b[0] - t[0]) * v, t[1] + (b[1] - t[1]) * v];
};

// Looks for the straight seams of a binder page inside one region.
// Returns the column and row boundaries as fractions, or null for a single card.
function seams(im, q) {
  const { data, width: W, height: H } = im, [qw, qh] = size(q), N = 200, w = Math.round(N * Math.min(1, qw / qh)), h = Math.round(N * Math.min(1, qh / qw));
  const g = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [px, py] = at(q, (x + .5) / w, (y + .5) / h), i = (Math.min(H - 1, Math.max(0, py | 0)) * W + Math.min(W - 1, Math.max(0, px | 0))) * 4;
    g[y * w + x] = .3 * data[i] + .59 * data[i + 1] + .11 * data[i + 2];
  }
  const prof = (len, other, get) => {
    const f = new Float32Array(len);
    for (let a = 1; a < len - 1; a++) { let c = 0; for (let b = 0; b < other; b++) if (Math.abs(get(a + 1, b) - get(a - 1, b)) > 18) c++; f[a] = c / other }
    return f;
  };
  const px = prof(w, h, (x, y) => g[y * w + x]), py = prof(h, w, (y, x) => g[y * w + x]);
  const cuts = (f, n) => {
    if (n == 1) return { c: [0, 1], s: 1 };
    const L = f.length, base = median(f), win = Math.max(2, Math.round(L * .05)), at = []; let s = 1;
    for (let k = 1; k < n; k++) {
      let b = 0, bi = 0; const mid = Math.round(L * k / n);
      for (let i = Math.max(1, mid - win); i <= Math.min(L - 2, mid + win); i++) { const v = f[i - 1] + f[i] + f[i + 1]; if (v > b) { b = v; bi = i } }
      b /= 2; if (b < .42 || b < base * 2.2 + .12) return null; s = Math.min(s, b); at.push(bi / L);
    }
    const step = n > 2 ? (at.at(-1) - at[0]) / (n - 2) : null;
    return { c: [step ? Math.max(0, at[0] - step) : 0, ...at, step ? Math.min(1, at.at(-1) + step) : 1], s };
  };
  let best = null;
  for (let c = 1; c <= 4; c++) for (let r = 1; r <= 4; r++) {
    if (c * r == 1) continue;
    const cell = (qw / c) / (qh / r), fit = Math.max(cell, 1 / cell) * CARD; if (fit < .78 || fit > 1.3) continue;
    const X = cuts(px, c), Y = cuts(py, r); if (!X || !Y) continue;
    if (!best || c * r > best.n) best = { n: c * r, xs: X.c, ys: Y.c };
  }
  return best;
}

const split = (q, xs, ys, pad = .025) => {
  const out = [];
  for (let r = 0; r < ys.length - 1; r++) for (let c = 0; c < xs.length - 1; c++) {
    const dx = (xs[c + 1] - xs[c]) * pad, dy = (ys[r + 1] - ys[r]) * pad, x0 = xs[c] + dx, x1 = xs[c + 1] - dx, y0 = ys[r] + dy, y1 = ys[r + 1] - dy;
    out.push([at(q, x0, y0), at(q, x1, y0), at(q, x1, y1), at(q, x0, y1)]);
  }
  return out;
};
const even = n => Array.from({ length: n + 1 }, (_, i) => i / n);

// layout: 'auto' or [cols, rows] to force a grid.
export function findCards(im, layout = 'auto') {
  const { width: W, height: H } = im, mask = foreground(im), found = [];
  if (mask) for (const b of blobs(mask, W, H)) {
    if (b.n < 60 || b.edge.length < 8) continue;
    const h = hull(b.edge), f = quadOf(h); if (!f || area(h) < W * H * .012) continue;
    const [w, t] = size(f.quad), r = Math.min(w, t) / Math.max(w, t);
    if (r < .58 || r > .84 || area(h) / f.rectArea < .82 || area(f.quad) / f.rectArea < .8) continue;
    found.push(f.quad);
  }
  // A region holding several others is a page, so keep the cards inside it.
  // A region holding just one other is a card with a framed picture, so keep the card.
  const inside = (p, q) => q.every((a, i) => { const b = q[(i + 1) % 4]; return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= 0 });
  const centre = q => [q.reduce((a, p) => a + p[0], 0) / 4, q.reduce((a, p) => a + p[1], 0) / 4];
  const kids = found.map(q => found.filter(o => o != q && area(o) < area(q) && inside(centre(o), q)));
  const drop = new Set(); kids.forEach((k, i) => { if (k.length > 1) drop.add(found[i]); else if (k.length == 1) drop.add(k[0]) });
  for (const q of drop) found.splice(found.indexOf(q), 1);
  const whole = [[W * .01, H * .01], [W * .99, H * .01], [W * .99, H * .99], [W * .01, H * .99]];
  let cards;
  if (layout != 'auto') {
    const outer = found.length == 1 ? found[0] : whole;
    cards = layout[0] * layout[1] == 1 ? [outer] : split(outer, even(layout[0]), even(layout[1]));
  } else if (found.length > 1) cards = found;
  else {
    const outer = found[0] || whole, g = seams(im, outer);
    cards = g ? split(outer, g.xs, g.ys) : [outer];
  }
  const rowH = median(cards.map(q => size(q)[1])) * .5;
  return cards.map(q => ({ q, m: centre(q) })).sort((a, b) => Math.abs(a.m[1] - b.m[1]) > rowH ? a.m[1] - b.m[1] : a.m[0] - b.m[0]).map(c => c.q).slice(0, 18);
}

// 3x3 homography taking the unit rectangle (w x h) onto a quad.
function homography(q, w, h) {
  const src = [[0, 0], [w, 0], [w, h], [0, h]], A = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = q[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; if (Math.abs(A[c][c]) < 1e-9) return null;
    for (let r = 0; r < 8; r++) if (r != c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k] }
  }
  return [...A.map((r, i) => r[8] / r[i]), 1];
}

// Flattens one card out of the full photo into an upright w x h ImageData.
export function flatten(src, q, w, h) {
  const M = homography(q, w, h), out = new ImageData(w, h); if (!M) return out;
  const { data: S, width: W, height: H } = src, D = out.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const z = M[6] * x + M[7] * y + 1, u = (M[0] * x + M[1] * y + M[2]) / z, v = (M[3] * x + M[4] * y + M[5]) / z;
    const x0 = Math.min(W - 2, Math.max(0, u | 0)), y0 = Math.min(H - 2, Math.max(0, v | 0)), fx = Math.min(1, Math.max(0, u - x0)), fy = Math.min(1, Math.max(0, v - y0));
    const i = (y0 * W + x0) * 4, o = (y * w + x) * 4;
    for (let k = 0; k < 3; k++) D[o + k] = (S[i + k] * (1 - fx) + S[i + 4 + k] * fx) * (1 - fy) + (S[i + W * 4 + k] * (1 - fx) + S[i + W * 4 + 4 + k] * fx) * fy;
    D[o + 3] = 255;
  }
  return out;
}
