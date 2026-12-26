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

// Keeps pixels whose 5x5 neighbourhood is at least `share` filled: removes
// speckle and thin lines, and trims about a pixel off the rim of solid shapes.
function solidify(raw, W, H, share) {
  const sum = new Uint32Array((W + 1) * (H + 1)), mask = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) sum[(y + 1) * (W + 1) + x + 1] = raw[y * W + x] + sum[y * (W + 1) + x + 1] + sum[(y + 1) * (W + 1) + x] - sum[y * (W + 1) + x];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const x0 = Math.max(0, x - 2), x1 = Math.min(W, x + 3), y0 = Math.max(0, y - 2), y1 = Math.min(H, y + 3);
    mask[y * W + x] = sum[y1 * (W + 1) + x1] - sum[y0 * (W + 1) + x1] - sum[y1 * (W + 1) + x0] + sum[y0 * (W + 1) + x0] >= (x1 - x0) * (y1 - y0) * share ? 1 : 0;
  }
  return mask;
}

// Everything the background can't reach. Strong colour edges act as walls and the
// background floods in from the photo's border, so a card with a visible outline
// stays dry even on a textured or unevenly lit table.
function enclosed({ data, width: W, height: H }) {
  const g = new Uint16Array(W * H), hist = new Uint32Array(1024);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = (y * W + x) * 4; let m = 0;
    for (let k = 0; k < 3; k++) m = Math.max(m, Math.abs(data[i + 4 + k] - data[i - 4 + k]) + Math.abs(data[i + W * 4 + k] - data[i - W * 4 + k]));
    g[y * W + x] = m; hist[Math.min(1023, m)]++;
  }
  let t = 0, seen = 0; while (t < 1023 && seen < W * H * .88) seen += hist[t++];
  t = Math.max(34, Math.min(t, 110));
  const wall = new Uint8Array(W * H);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) if (g[y * W + x] > t) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) wall[(y + dy) * W + x + dx] = 1;
  const wet = new Uint8Array(W * H), stack = new Int32Array(W * H); let top = 0;
  const pour = p => { if (!wall[p] && !wet[p]) { wet[p] = 1; stack[top++] = p } };
  for (let x = 0; x < W; x++) { pour(x); pour((H - 1) * W + x) } for (let y = 0; y < H; y++) { pour(y * W); pour(y * W + W - 1) }
  while (top) { const p = stack[--top], x = p % W; if (x > 0) pour(p - 1); if (x < W - 1) pour(p + 1); if (p >= W) pour(p - W); if (p < W * (H - 1)) pour(p + W) }
  const dry = new Uint8Array(W * H); for (let p = 0; p < W * H; p++) dry[p] = wet[p] ? 0 : 1;
  return solidify(dry, W, H, .84);
}

// Pixels that don't look like the photo's background. The background is
// whatever colours are common around the photo's edge (table, shadow, a sleeve),
// so textured or unevenly lit surfaces still count as background.
function foreground({ data, width: W, height: H }) {
  const m = Math.max(2, Math.round(Math.min(W, H) * .04)), bins = new Map(); let ring = 0;
  const bin = i => { const r = data[i], g = data[i + 1], b = data[i + 2]; return [(r - g + 256) >> 4, (b - g + 256) >> 4, ((r + g + b) / 3) >> 5] };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (x >= m && x < W - m && y >= m && y < H - m) { x = W - m - 1; continue }
    const k = bin((y * W + x) * 4).join(); bins.set(k, (bins.get(k) || 0) + 1); ring++;
  }
  const bg = new Set();
  for (const [k, n] of bins) if (n >= ring * .012) { const [u, v, l] = k.split(',').map(Number); for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) for (let d = -1; d <= 1; d++) bg.add((u + a) * 4096 + (v + c) * 64 + l + d) }
  const raw = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) { const [u, v, l] = bin(p * 4); raw[p] = bg.has(u * 4096 + v * 64 + l) ? 0 : 1 }
  return solidify(raw, W, H, .5);
}

// Finds one card on a busy or unevenly lit surface, in two steps. First a rough
// box around the busiest part of the photo (print has far more detail than a
// table). Then each side of the box is moved to the nearest long straight edge.
function frame({ data, width: W, height: H }) {
  const k = Math.max(1, Math.round(Math.max(W, H) / 160)), w = (W / k) | 0, h = (H / k) | 0, g = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) { let s = 0; for (let b = 0; b < k; b++) for (let a = 0; a < k; a++) s += data[((y * k + b) * W + x * k + a) * 4 + c]; g[(y * w + x) * 3 + c] = s / (k * k) }
  const dif = (p, q) => Math.max(Math.abs(g[p * 3] - g[q * 3]), Math.abs(g[p * 3 + 1] - g[q * 3 + 1]), Math.abs(g[p * 3 + 2] - g[q * 3 + 2]));
  const dx = new Float32Array(w * h), dy = new Float32Array(w * h), busy = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const p = y * w + x; dx[p] = dif(p + 1, p - 1); dy[p] = dif(p + w, p - w); busy[p] = Math.min(80, dx[p] + dy[p]) }
  // Step 1: blur the detail map, split it with Otsu, keep the biggest blob.
  const r = Math.max(2, Math.round(Math.min(w, h) * .05)), sum = new Float64Array((w + 1) * (h + 1)), level = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) sum[(y + 1) * (w + 1) + x + 1] = busy[y * w + x] + sum[y * (w + 1) + x + 1] + sum[(y + 1) * (w + 1) + x] - sum[y * (w + 1) + x];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1); level[y * w + x] = Math.min(255, 3 * (sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0))) }
  const t = otsu(level), mask = new Uint8Array(w * h); for (let p = 0; p < w * h; p++) mask[p] = level[p] > t ? 1 : 0;
  const big = blobs(mask, w, h).sort((a, b) => b.n - a.n)[0]; if (!big || big.n < w * h * .03 || big.n > w * h * .9) return null;
  const xs = big.edge.map(p => p[0]).sort((a, b) => a - b), ys = big.edge.map(p => p[1]).sort((a, b) => a - b), cut = a => [a[Math.floor(a.length * .03)], a[Math.ceil(a.length * .97) - 1]];
  let [x0, x1] = cut(xs), [y0, y1] = cut(ys);
  // Step 2: the blur leaves the box up to r too wide, so look from just outside
  // each side inwards and stop at the first line that is an edge most of the way along.
  const edge = Math.max(24, 1.2 * t / 3), bw = x1 - x0, bh = y1 - y0;
  const cover = (vertical, at, from, to) => { let n = 0; for (let i = from; i < to; i++) { const p = vertical ? i * w + at : at * w + i; if ((vertical ? Math.max(dx[p - 1] || 0, dx[p], dx[p + 1] || 0) : Math.max(dy[p - w] || 0, dy[p], dy[p + w] || 0)) > edge) n++ } return n / Math.max(1, to - from) };
  // side: the box's current edge; dir: +1 if "inwards" means increasing. Falls
  // back to pulling the side in by a little over half the blur when no line is found.
  const snap = (vertical, side, dir, from, to, lim) => {
    const c = []; for (let i = -r; i <= Math.round(r * 1.6); i++) { const at = side + dir * i; if (at >= 1 && at <= lim - 2) c.push([at, cover(vertical, at, from, to)]) }
    const top = Math.max(0, ...c.map(v => v[1]));
    return top < .5 ? Math.max(1, Math.min(lim - 2, side + dir * Math.round(r * .6))) : c.find(v => v[1] >= Math.max(.5, top * .8))[0];
  };
  const ya = Math.round(y0 + bh * .2), yb = Math.round(y1 - bh * .2), xa = Math.round(x0 + bw * .2), xb = Math.round(x1 - bw * .2);
  const L = snap(true, x0, 1, ya, yb, w), R = snap(true, x1, -1, ya, yb, w), T = snap(false, y0, 1, xa, xb, h), B = snap(false, y1, -1, xa, xb, h);
  if (R - L < 8 || B - T < 8) return null;
  x0 = L; x1 = R; y0 = T; y1 = B;
  return [[x0, y0], [x1 + 1, y0], [x1 + 1, y1 + 1], [x0, y1 + 1]].map(p => [Math.min(W, p[0] * k), Math.min(H, p[1] * k)]);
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
      b /= 2; if (b < .55 || b < base * 2.2 + .12) return null; s = Math.min(s, b); at.push(bi / L);
    }
    const step = n > 2 ? (at.at(-1) - at[0]) / (n - 2) : null;
    return { c: [step ? Math.max(0, at[0] - step) : 0, ...at, step ? Math.min(1, at.at(-1) + step) : 1], s };
  };
  let best = null;
  for (let c = 1; c <= 4; c++) for (let r = 1; r <= 4; r++) {
    if (c * r < 4) continue; // one loose card or two side by side are found as shapes, not seams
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
  const { width: W, height: H } = im; let found = [];
  // Shapes first, by outline and by colour: this is what separates several
  // cards. Whichever way finds more card shapes wins.
  for (const mask of [enclosed, foreground]) {
    const got = [];
    for (const b of blobs(mask(im), W, H)) {
      if (b.n < 60 || b.edge.length < 8) continue;
      const h = hull(b.edge), f = quadOf(h); if (!f || area(h) < W * H * .012) continue;
      const [w, t] = size(f.quad), r = Math.min(w, t) / Math.max(w, t);
      if (r >= .58 && r <= .84 && Math.min(area(h), area(f.quad)) / f.rectArea >= .8) got.push(f.quad);
    }
    if (got.length > found.length) found = got;
  }
  // A region holding several others is a page, so keep the cards inside it.
  // A region holding just one other is a card with a framed picture, so keep the card.
  const inside = (p, q) => q.every((a, i) => { const b = q[(i + 1) % 4]; return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= 0 });
  const centre = q => [q.reduce((a, p) => a + p[0], 0) / 4, q.reduce((a, p) => a + p[1], 0) / 4];
  const kids = found.map(q => found.filter(o => o != q && area(o) < area(q) && inside(centre(o), q)));
  const drop = new Set(); kids.forEach((k, i) => { if (k.length > 1) drop.add(found[i]); else if (k.length == 1) drop.add(k[0]) });
  for (const q of drop) found.splice(found.indexOf(q), 1);
  // With one shape or none, trust the straight-edged frame search instead,
  // unless the one shape is clearly bigger than the frame (a whole page).
  if (found.length < 2) { const f = frame(im); if (f && (!found.length || area(f) > area(found[0]) * .6)) found = [f] }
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
  // Several cards in a grid with a few gaps (a dark card on a dark page):
  // fill each gap with a card-sized box where the rows and columns cross.
  if (layout == 'auto' && cards.length >= 4) {
    const cw = median(cards.map(q => size(q)[0])), ch = median(cards.map(q => size(q)[1])), mids = cards.map(centre);
    const lanes = (k, gap) => { const v = mids.map(m => m[k]).sort((a, b) => a - b), out = [[v[0]]]; for (const x of v.slice(1)) x - out.at(-1).at(-1) > gap ? out.push([x]) : out.at(-1).push(x); return out.map(g => g.reduce((a, b) => a + b) / g.length) };
    const xs = lanes(0, cw * .5), ys = lanes(1, ch * .5), gaps = [];
    for (const y of ys) for (const x of xs) if (!mids.some(m => Math.abs(m[0] - x) < cw * .5 && Math.abs(m[1] - y) < ch * .5)) gaps.push([[x - cw / 2, y - ch / 2], [x + cw / 2, y - ch / 2], [x + cw / 2, y + ch / 2], [x - cw / 2, y + ch / 2]]);
    if (gaps.length && gaps.length <= cards.length / 2) cards.push(...gaps);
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
