// Копия игры на телефоне: принимает снимки сервера и сглаживает движение.
import { Streets, move, pushPoint, readSnapshot, bodyLength, bodyRadius, TICK, SPEED, BOOST } from './sim.js';
import { City } from './draw.js';

const LAG = 70;                    // соперников показываем чуть в прошлом, чтобы они двигались плавно

export class World {
  constructor(map, state) {
    this.map = map; this.city = new City(map); this.streets = new Streets(map);
    this.snakes = new Map(); this.food = new Map(); this.flying = []; this.me = null; this.rtt = 40; this.off = null;
    this.inputs = [{ t: 0, a: 0, b: false }];
    for (const s of state.snakes) this.add(s);
    for (let i = 0; i < state.food.length; i += 4) this.food.set(state.food[i], { id: state.food[i], x: state.food[i + 1], y: state.food[i + 2], v: state.food[i + 3] });
    this.tick = state.tick;
  }
  add(p) {
    const s = { ...p, pts: [], hist: [], rx: p.x, ry: p.y, ra: p.a };
    let d = 0; for (let i = 0; i < p.pts.length; i += 2) { if (i) d += Math.hypot(p.pts[i] - p.pts[i - 2], p.pts[i + 1] - p.pts[i - 1]); s.pts.push({ x: p.pts[i], y: p.pts[i + 1], d }); }
    this.snakes.set(s.id, s); return s;
  }
  snapshot(buf, now) {
    const f = readSnapshot(buf); this.tick = f.tick;
    // часы сервера: берём самый быстрый из недавних пакетов
    const o = f.tick * TICK - now; this.off = this.off === null || Math.abs(o - this.off) > 1500 ? o : Math.max(o, this.off - .4);
    for (const n of f.snakes) {
      const s = this.snakes.get(n.id); if (!s) continue;
      const before = s === this.me && s.hist.length ? this.predict(s, now) : null;
      Object.assign(s, n);
      s.hist.push({ t: f.tick * TICK, x: n.x, y: n.y, a: n.a }); if (s.hist.length > 12) s.hist.shift();
      pushPoint(s, n.x, n.y);
      if (before) {
        const p = this.predict(s, now); let ex = (s.ex || 0) + before.x - p.x, ey = (s.ey || 0) + before.y - p.y;
        if (Math.hypot(ex, ey) > 60) ex = ey = 0;
        s.ex = ex; s.ey = ey;
      }
    }
    const got = [];
    for (const [id, sid] of f.eaten) { const e = this.food.get(id), s = this.snakes.get(sid); this.food.delete(id); if (e && s) { this.flying.push({ f: e, s, t: now }); if (s === this.me) got.push(e); } }
    for (const a of f.added) this.food.set(a.id, a);
    return got;
  }
  input(a, b, now) { this.inputs.push({ t: now, a, b }); if (this.inputs.length > 60) this.inputs.shift(); }
  // Где моя голова будет на сервере, когда туда дойдёт то, что я нажимаю сейчас.
  predict(s, now) {
    const last = s.hist[s.hist.length - 1], h = { x: last.x, y: last.y, a: last.a }, path = [];
    let left = Math.max(0, Math.min(450, now + this.off - last.t + this.rtt)), t = now - left, i = 0;
    while (left > 0.5) {
      const dt = Math.min(left, TICK);
      while (i + 1 < this.inputs.length && this.inputs[i + 1].t <= t) i++;
      const u = this.inputs[i]; move(h, u.a, u.b && s.mass > 12 ? BOOST : SPEED, bodyRadius(s.mass), this.streets, dt / 1000);
      path.push(h.x, h.y); left -= dt; t += dt;
    }
    return { ...h, path };
  }
  // Точки для рисования, от головы к хвосту.
  path(s, now, dt) {
    const out = []; let max = Infinity;
    if (s === this.me && s.hist.length) {
      const p = this.predict(s, now), k = Math.exp(-dt / 90), n = p.path.length / 2; s.ex = (s.ex || 0) * k; s.ey = (s.ey || 0) * k;
      for (let i = n - 1; i >= 0; i--) { const w = (i + 1) / n; out.push(p.path[i * 2] + s.ex * w, p.path[i * 2 + 1] + s.ey * w); }
      out.push(s.x, s.y); s.ra = p.a; s.look = this.inputs[this.inputs.length - 1].a;
    } else if (s.hist.length) {
      const T = now + this.off - LAG, h = s.hist; let i = h.length - 1; while (i > 0 && h[i].t > T) i--;
      const a = h[i], b = h[i + 1];
      if (b && a.t <= T) {
        const u = (T - a.t) / (b.t - a.t), da = Math.atan2(Math.sin(b.a - a.a), Math.cos(b.a - a.a));
        out.push(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u); s.ra = a.a + da * u; out.push(a.x, a.y); max = b.t;
      } else { out.push(a.x, a.y); s.ra = a.a; if (b) max = b.t; }
      s.look = s.ra;
      if (max < Infinity) {        // не рисуем точки хвоста, до которых голова ещё не дошла
        const l = s.pts[s.pts.length - 1]; max = l.d; let q = h.length - 1, c = Math.hypot(h[q].x - l.x, h[q].y - l.y); max += c;
        while (q > i) { max -= Math.hypot(h[q].x - h[q - 1].x, h[q].y - h[q - 1].y); q--; }
      }
    } else out.push(s.x, s.y);
    let len = bodyLength(s.mass), x = out[0], y = out[1]; const res = [x, y];
    const go = (nx, ny) => {
      const d = Math.hypot(nx - x, ny - y); if (d < .3) return true;
      if (d >= len) { res.push(x + (nx - x) * len / d, y + (ny - y) * len / d); return false; }
      len -= d; res.push(nx, ny); x = nx; y = ny; return true;
    };
    let ok = true;
    for (let i = 2; ok && i < out.length; i += 2) ok = go(out[i], out[i + 1]);
    for (let i = s.pts.length - 1; ok && i >= 0; i--) if (s.pts[i].d <= max + .5) ok = go(s.pts[i].x, s.pts[i].y);
    s.rx = res[0]; s.ry = res[1];
    return res;
  }
}
