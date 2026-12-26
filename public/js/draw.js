// Рисование: город плитками, еда, змейки, мини-карта.
import { bodyLength, bodyRadius, COLORS } from './sim.js';

const INK = '#16262d', ROAD = '#2b414b', CURB = '#8a6238', GROUND = '#dca566', GREEN = '#8fae4a', WATER = '#3fa7cf';
const ROOFS = ['#f6e3c0', '#efcf9c', '#e98a62', '#c9d3cc', '#f3d9b0'], WALLS = ['#b98f5d', '#ad7f4c', '#a4502f', '#84928c', '#b58d62'];
const TILE = 160;                  // метров в одной плитке

export class City {
  constructor(map) {
    this.map = map; this.tiles = new Map(); this.scale = 0;
    const cut = (a, from, pad) => {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (let i = from; i < a.length; i += 2) { x0 = Math.min(x0, a[i]); x1 = Math.max(x1, a[i]); y0 = Math.min(y0, a[i + 1]); y1 = Math.max(y1, a[i + 1]); }
      return { a, b: [x0 - pad, y0 - pad, x1 + pad, y1 + pad] };
    };
    this.roads = map.roads.map(r => cut(r, 2, r[0] + 4)); this.buildings = map.buildings.map(b => cut(b, 1, 6));
    this.water = map.water.map(w => cut(w, 0, 2)); this.green = map.green.map(g => cut(g, 0, 2));
  }
  tile(tx, ty, scale, allow) {
    const k = tx + ',' + ty, old = this.tiles.get(k);
    if (old && old.scale === scale) { old.used = ++this.clock; return old; }
    if (!allow.n) return old;
    allow.n--;
    const c = old ? old.c : document.createElement('canvas'), px = Math.ceil(TILE * scale);
    c.width = c.height = px;
    const g = c.getContext('2d', { alpha: false });
    g.scale(px / TILE, px / TILE); g.translate(-tx * TILE, -ty * TILE);
    this.paint(g, tx * TILE, ty * TILE, (tx + 1) * TILE, (ty + 1) * TILE);
    const t = { c, scale, used: ++this.clock };
    this.tiles.set(k, t);
    if (this.tiles.size > 40) {
      let a, m = 1e18; for (const [q, v] of this.tiles) if (v.used < m) { m = v.used; a = q; }
      this.tiles.get(a).c.width = 0; this.tiles.delete(a);
    }
    return t;
  }
  clock = 0;
  paint(g, x0, y0, x1, y1) {
    const inside = o => o.b[0] < x1 && o.b[2] > x0 && o.b[1] < y1 && o.b[3] > y0;
    const poly = (a, from) => { g.beginPath(); for (let i = from; i < a.length; i += 2) g.lineTo(a[i], a[i + 1]); g.closePath(); };
    g.fillStyle = GROUND; g.fillRect(x0, y0, x1 - x0, y1 - y0);
    g.fillStyle = '#d0965a';
    for (let y = Math.floor(y0 / 23) - 1; y * 23 < y1 + 9; y++) for (let x = Math.floor(x0 / 23) - 1; x * 23 < x1 + 9; x++) {
      const n = Math.abs(Math.sin(x * 127.1 + y * 311.7) * 43758.5) % 1;
      g.beginPath(); g.arc(x * 23 + n * 20, y * 23 + (n * 7 % 1) * 20, .7 + n, 0, 7); g.fill();
    }
    g.fillStyle = GREEN; for (const o of this.green) if (inside(o)) { poly(o.a, 0); g.fill(); }
    g.fillStyle = WATER; for (const o of this.water) if (inside(o)) { poly(o.a, 0); g.fill(); }
    const roads = this.roads.filter(inside), line = a => { g.beginPath(); for (let i = 2; i < a.length; i += 2) g.lineTo(a[i], a[i + 1]); };
    g.lineCap = g.lineJoin = 'round';
    g.strokeStyle = CURB; for (const { a } of roads) { line(a); g.lineWidth = a[0] * 2 + 3; g.stroke(); }
    g.strokeStyle = ROAD; for (const { a } of roads) { line(a); g.lineWidth = a[0] * 2; g.stroke(); }
    g.lineCap = 'butt'; g.setLineDash([7, 9]); g.lineWidth = .9; g.strokeStyle = '#ffffff30';
    for (const { a } of roads) if (a[0] > 13) { line(a); g.stroke(); }
    g.setLineDash([]);
    for (const { a } of this.buildings.filter(inside).sort((p, q) => p.b[3] - q.b[3])) {
      const h = Math.min(5, 1.4 + a[0] * .5), k = a[0] > 3 ? (a[1] + a[2]) % 2 ? 3 : 0 : (a[1] * 7 + a[2]) % 5;
      g.save(); g.fillStyle = WALLS[k]; g.strokeStyle = WALLS[k]; g.lineWidth = .6;
      poly(a, 1); g.fill();
      for (let i = 1; i < h; i++) { g.translate(0, -1); poly(a, 1); g.fill(); }
      g.translate(0, -(h - Math.ceil(h) + 1)); poly(a, 1); g.fillStyle = ROOFS[k]; g.fill(); g.stroke();
      g.restore();
    }
    g.font = '500 8.5px Rubik, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffffff75';
    for (const [n, x, y, a] of this.map.labels) if (x > x0 - 130 && x < x1 + 130 && y > y0 - 130 && y < y1 + 130) {
      g.save(); g.translate(x, y); g.rotate(a); g.fillText(n, 0, -5); g.restore();
    }
  }
  draw(g, cam, W, H) {
    const scale = Math.round(Math.min(cam.s, 4) * 8) / 8, allow = { n: 2 };
    if (!this.tiles.size) allow.n = 40;
    const x0 = cam.x - W / 2 / cam.s, y0 = cam.y - H / 2 / cam.s, x1 = cam.x + W / 2 / cam.s, y1 = cam.y + H / 2 / cam.s;
    g.fillStyle = GROUND; g.fillRect(0, 0, W, H);
    const S = v => Math.round(v * cam.s);
    const need = [];
    for (let ty = Math.floor(y0 / TILE); ty * TILE < y1; ty++) for (let tx = Math.floor(x0 / TILE); tx * TILE < x1; tx++) need.push([tx, ty]);
    for (const [tx, ty] of need) {
      const t = this.tile(tx, ty, scale, allow); if (!t) continue;
      const a = S(tx * TILE - x0), b = S(ty * TILE - y0);
      g.drawImage(t.c, a, b, S((tx + 1) * TILE - x0) - a, S((ty + 1) * TILE - y0) - b);
    }
    if (allow.n) for (const [tx, ty] of need) for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (allow.n && this.tiles.size < 38) this.tile(tx + i, ty + j, scale, allow);
  }
  street(x, y) {                   // название ближайшей улицы
    let best = -1e9, name = '';
    for (const { a, b } of this.roads) if (a[1] >= 0 && x > b[0] && x < b[2] && y > b[1] && y < b[3]) for (let i = 2; i + 3 < a.length; i += 2) {
      const dx = a[i + 2] - a[i], dy = a[i + 3] - a[i + 1], l = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - a[i]) * dx + (y - a[i + 1]) * dy) / l));
      const v = a[0] - Math.hypot(x - a[i] - dx * t, y - a[i + 1] - dy * t); if (v > best) { best = v; name = this.map.names[a[1]]; }
    }
    return name;
  }
  mini(size) {
    const c = document.createElement('canvas'), m = this.map, k = size / Math.max(m.w, m.h);
    c.width = Math.ceil(m.w * k); c.height = Math.ceil(m.h * k);
    const g = c.getContext('2d'); g.scale(k, k); g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#ffffff8c';
    for (const r of m.roads) { g.lineWidth = Math.max(r[0] * 1.5, 1.1 / k); g.beginPath(); for (let i = 2; i < r.length; i += 2) g.lineTo(r[i], r[i + 1]); g.stroke(); }
    c.k = k; return c;
  }
}

// ---- еда: баурсаки и то, что остаётся от побеждённых ----
const sprites = new Map();
function foodSprite(kind, px) {
  const key = kind + ':' + px; let c = sprites.get(key); if (c) return c;
  c = document.createElement('canvas'); c.width = c.height = px; const g = c.getContext('2d'), r = px / 2;
  if (kind === 0) {
    const f = g.createRadialGradient(r * .75, r * .65, r * .1, r, r, r * .85);
    f.addColorStop(0, '#ffe2a0'); f.addColorStop(.55, '#f0a63c'); f.addColorStop(1, '#a85a17');
    g.fillStyle = f; g.beginPath(); g.ellipse(r, r, r * .82, r * .7, -.35, 0, 7); g.fill();
    g.strokeStyle = '#8a4712aa'; g.lineWidth = px * .05; g.beginPath(); g.arc(r * 1.05, r * .62, r * .45, .5, 2.4); g.stroke();
  } else {
    const col = COLORS[kind - 1], f = g.createRadialGradient(r, r, r * .15, r, r, r);
    f.addColorStop(0, '#fff'); f.addColorStop(.35, col); f.addColorStop(.6, col + '66'); f.addColorStop(1, col + '00');
    g.fillStyle = f; g.fillRect(0, 0, px, px);
  }
  sprites.set(key, c); return c;
}
export function drawFood(g, cam, W, H, food, flying, now) {
  const x0 = cam.x - W / 2 / cam.s - 10, y0 = cam.y - H / 2 / cam.s - 10, x1 = cam.x + W / 2 / cam.s + 10, y1 = cam.y + H / 2 / cam.s + 10;
  const put = (f, x, y, k) => {
    const size = f.v > 1 ? 11 + Math.min(12, f.v * 1.1) : 7.5, px = Math.ceil(size * cam.s / 6) * 6, d = size * cam.s * k;
    g.drawImage(foodSprite(f.v > 1 ? 1 + f.id % COLORS.length : 0, px), (x - x0 - 10) * cam.s - d / 2, (y - y0 - 10) * cam.s - d / 2, d, d);
  };
  for (const f of food.values()) if (f.x > x0 && f.x < x1 && f.y > y0 && f.y < y1) put(f, f.x, f.y, 1 + Math.sin(now / 260 + f.id) * .09);
  for (const e of flying) { const t = (now - e.t) / 130; put(e.f, e.f.x + (e.s.rx - e.f.x) * t, e.f.y + (e.s.ry - e.f.y) * t, 1 - t * .6); }
}

// ---- змейка: path это точки от головы к хвосту [x, y, x, y, ...] ----
export function drawSnake(g, s, path, now, opt) {
  const r = bodyRadius(s.mass), col = COLORS[s.color] || COLORS[0], x = path[0], y = path[1];
  const trace = () => { g.beginPath(); g.moveTo(x, y); for (let i = 2; i < path.length; i += 2) g.lineTo(path[i], path[i + 1]); };
  g.save(); g.lineCap = g.lineJoin = 'round';
  if (s.safe) g.globalAlpha = .45 + .25 * Math.sin(now / 90);
  if (s.boosting) { g.strokeStyle = col + '55'; g.lineWidth = r * 3.1; trace(); g.stroke(); }
  g.strokeStyle = INK; g.lineWidth = r * 2 + 2.4; trace(); g.stroke();
  g.strokeStyle = col; g.lineWidth = r * 2; g.stroke();
  g.lineCap = 'butt'; g.strokeStyle = '#0000002e'; g.setLineDash([r * .9, r * 1.5]); g.lineDashOffset = -r; g.stroke();
  g.setLineDash([]); g.lineCap = 'round'; g.strokeStyle = '#ffffff4d'; g.lineWidth = r * .5; g.stroke();
  // голова
  g.translate(x, y); g.rotate(s.ra);
  if (now / 900 + s.id * .37 & 1 && now % 900 < 260) {
    g.strokeStyle = '#d8203c'; g.lineWidth = r * .22; g.beginPath(); g.moveTo(r, 0); g.lineTo(r * 2, 0); g.lineTo(r * 2.4, -r * .3); g.moveTo(r * 2, 0); g.lineTo(r * 2.4, r * .3); g.stroke();
  }
  g.fillStyle = col; g.strokeStyle = INK; g.lineWidth = 1.2; g.beginPath(); g.ellipse(r * .15, 0, r * 1.3, r * 1.18, 0, 0, 7); g.fill(); g.stroke();
  for (const side of [-1, 1]) {
    g.fillStyle = '#fff'; g.beginPath(); g.arc(r * .5, side * r * .6, r * .5, 0, 7); g.fill(); g.lineWidth = .8; g.stroke();
    const d = (s.look ?? s.ra) - s.ra; g.fillStyle = '#111'; g.beginPath(); g.arc(r * .5 + Math.cos(d) * r * .2, side * r * .6 + Math.sin(d) * r * .2, r * .26, 0, 7); g.fill();
  }
  g.rotate(-s.ra);
  if (opt.leader) {
    g.fillStyle = '#ffd23c'; g.strokeStyle = INK; g.lineWidth = .8; const h = -r * 1.5; g.beginPath();
    for (const [a, b] of [[-1, 0], [-1.1, -1], [-.5, -.5], [0, -1.2], [.5, -.5], [1.1, -1], [1, 0]]) g.lineTo(a * r * .85, h + b * r * .85); g.closePath(); g.fill(); g.stroke();
  }
  if (opt.name) {
    g.font = `800 ${opt.font}px Rubik, sans-serif`; g.textAlign = 'center'; g.lineWidth = opt.font * .28; g.strokeStyle = INK; g.fillStyle = '#fff';
    const ty = -r * (opt.leader ? 2.9 : 1.8); g.strokeText(s.name, 0, ty); g.fillText(s.name, 0, ty);
  }
  g.restore();
}
