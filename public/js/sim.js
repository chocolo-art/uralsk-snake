// Правила игры. Один и тот же файл работает на сервере, в телефоне (предсказание
// движения своей змейки) и в одиночной версии с ботами.

export const TICK = 50;            // шаг игры, мс
export const SPEED = 75;           // метров в секунду
export const BOOST = 135;
export const TURN = 6.5;           // радиан в секунду
export const COLORS = ['#ff5a4e', '#ffc42e', '#57d96b', '#38c7ff', '#b98bff', '#ff8ad0', '#ff9440', '#f4f1e6'];

const STEP = 5;                    // расстояние между точками хвоста
const START_MASS = 10;
const FOOD = 320;
const SAFE_TICKS = 40;             // неуязвимость после появления
const ORPHAN_TICKS = 160;          // сколько змейка ждёт игрока, у которого пропала связь
const MAX_PLAYERS = 24;
const BOT_NAMES = ['Чаганский уж', 'Осётр', 'Степной полоз', 'Сом с Урала', 'Маршрутка', 'Дед с рыбалки',
  'Щука', 'Тушканчик', 'Баурсак', 'Судак', 'Сайгак', 'Перекати-поле'];

export const bodyLength = m => 40 + 9 * Math.pow(m, 0.62);
export const bodyRadius = m => 5 + Math.min(4.5, Math.sqrt(m) / 7);
const q = v => Math.round(v * 10) / 10;
const wrap = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

// Поле улиц: в каждой точке карты хранит, сколько метров до края улицы
// (больше нуля на улице, меньше нуля в квартале).
export class Streets {
  constructor(map) {
    const c = this.c = 4, w = this.w = Math.ceil(map.w / c) + 1, h = this.h = Math.ceil(map.h / c) + 1;
    const g = this.g = new Float32Array(w * h).fill(-12);
    for (const r of map.roads) {
      const hw = r[0], pad = hw + 12;
      for (let i = 2; i + 3 < r.length; i += 2) {
        const ax = r[i], ay = r[i + 1], dx = r[i + 2] - ax, dy = r[i + 3] - ay, l2 = dx * dx + dy * dy || 1;
        const x0 = Math.max(0, Math.floor((Math.min(ax, ax + dx) - pad) / c)), x1 = Math.min(w - 1, Math.ceil((Math.max(ax, ax + dx) + pad) / c));
        const y0 = Math.max(0, Math.floor((Math.min(ay, ay + dy) - pad) / c)), y1 = Math.min(h - 1, Math.ceil((Math.max(ay, ay + dy) + pad) / c));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const px = x * c - ax, py = y * c - ay, t = Math.max(0, Math.min(1, (px * dx + py * dy) / l2));
          const v = hw - Math.hypot(px - dx * t, py - dy * t), k = y * w + x;
          if (v > g[k]) g[k] = v;
        }
      }
    }
  }
  at(x, y) {
    const { c, w, h, g } = this;
    x = Math.max(0, Math.min(w - 1.001, x / c)); y = Math.max(0, Math.min(h - 1.001, y / c));
    const i = x | 0, j = y | 0, u = x - i, v = y - j, k = j * w + i;
    return (g[k] * (1 - u) + g[k + 1] * u) * (1 - v) + (g[k + w] * (1 - u) + g[k + w + 1] * u) * v;
  }
}

// Сдвигает голову h {x, y, a} на dt секунд. Стены не убивают: змейка скользит вдоль них.
export function move(h, target, speed, r, streets, dt) {
  const d = wrap(target - h.a), m = TURN * dt;
  h.a = wrap(h.a + Math.max(-m, Math.min(m, d)));
  h.x += Math.cos(h.a) * speed * dt;
  h.y += Math.sin(h.a) * speed * dt;
  for (let i = 0; i < 3; i++) {
    const f = streets.at(h.x, h.y);
    if (f >= r) break;
    let nx = streets.at(h.x + 3, h.y) - streets.at(h.x - 3, h.y), ny = streets.at(h.x, h.y + 3) - streets.at(h.x, h.y - 3);
    const l = Math.hypot(nx, ny);
    if (l < 1e-4) break;
    nx /= l; ny /= l;
    h.x += nx * (r - f); h.y += ny * (r - f);
    const c = Math.cos(h.a), s = Math.sin(h.a);
    if (c * nx + s * ny < 0) {
      const side = c * -ny + s * nx >= 0 ? 1 : -1;
      h.a = Math.atan2(nx * side + ny * 0.05, -ny * side + nx * 0.05);
    }
  }
}

// Хвост: точки {x, y, d}, где d это путь, пройденный головой с начала игры.
export function pushPoint(s, x, y) {
  const p = s.pts, l = p[p.length - 1], d = Math.hypot(x - l.x, y - l.y);
  if (d < STEP) return;
  p.push({ x, y, d: l.d + d });
  const tail = l.d + d - bodyLength(s.mass) - 12;
  while (p.length > 2 && p[1].d < tail) p.shift();
}

function segDist2(px, py, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / l)) : 0;
  const x = px - a.x - dx * t, y = py - a.y - dy * t;
  return x * x + y * y;
}

export class Game {
  constructor(map, { bots = 8, random = Math.random } = {}) {
    this.map = map; this.streets = new Streets(map); this.random = random;
    this.total = bots;             // ботов столько, чтобы всего змеек было не меньше этого числа
    this.snakes = new Map(); this.food = new Map();
    this.tickNo = 0; this.nextFood = 1; this.nextId = 1;
    this.events = []; this.eaten = []; this.added = [];
    this.segs = []; let sum = 0;
    for (const r of map.roads) for (let i = 2; i + 3 < r.length; i += 2) {
      sum += Math.hypot(r[i + 2] - r[i], r[i + 3] - r[i + 1]);
      this.segs.push([sum, r[i], r[i + 1], r[i + 2], r[i + 3], r[0]]);
    }
    this.roadLength = sum;
    while (this.food.size < FOOD) this.scatter();
    this.fillBots();
    this.flush();
  }

  spot() {
    const k = this.random() * this.roadLength, s = this.segs.find(v => v[0] >= k) || this.segs[0];
    const t = this.random(), j = (this.random() * 2 - 1) * (s[5] - 7), l = Math.hypot(s[3] - s[1], s[4] - s[2]) || 1;
    return { x: s[1] + (s[3] - s[1]) * t - (s[4] - s[2]) / l * j, y: s[2] + (s[4] - s[2]) * t + (s[3] - s[1]) / l * j, a: Math.atan2(s[4] - s[2], s[3] - s[1]) };
  }
  scatter() { const p = this.spot(); this.addFood(p.x, p.y, 1); }
  addFood(x, y, v) {
    if (this.food.size > 3000) return;
    let id; do { id = this.nextFood; this.nextFood = this.nextFood % 65535 + 1; } while (this.food.has(id));
    const f = { id, x: q(Math.max(0, x)), y: q(Math.max(0, y)), v: Math.max(1, Math.min(255, Math.round(v))) };
    this.food.set(id, f); this.added.push(f);
  }

  humans() { let n = 0; for (const s of this.snakes.values()) if (!s.bot) n++; return n; }

  spawn(name, color, bot = false) {
    if (!bot && this.humans() >= MAX_PLAYERS) return null;
    while (this.snakes.has(this.nextId)) this.nextId = this.nextId % 250 + 1;
    let best, bd = -1;
    for (let i = 0; i < 14; i++) {
      const p = this.spot(); let d = 1e9;
      for (const s of this.snakes.values()) for (let k = 0; k < s.pts.length; k += 3) d = Math.min(d, Math.hypot(s.pts[k].x - p.x, s.pts[k].y - p.y));
      d = Math.min(d, 450) + this.random() * 60;
      if (d > bd) { bd = d; best = p; }
    }
    const h = { x: best.x, y: best.y, a: best.a };
    move(h, h.a, 0, 6, this.streets, 0);
    const s = { id: this.nextId, name, color, bot, x: q(h.x), y: q(h.y), a: h.a, target: h.a, boost: false, boosting: false,
      mass: START_MASS, kills: 0, born: this.tickNo, orphan: 0, burn: 0, pts: [] };
    this.nextId = this.nextId % 250 + 1;
    s.pts.push({ x: s.x, y: s.y, d: 0 });
    this.snakes.set(s.id, s);
    this.events.push({ t: 'spawn', s: this.pack(s) });
    return s;
  }
  fillBots() {
    const bots = [...this.snakes.values()].filter(s => s.bot), want = Math.max(0, this.total - this.humans());
    for (let n = bots.length; n < want; n++) {
      const used = new Set([...this.snakes.values()].map(s => s.name));
      const free = BOT_NAMES.filter(b => !used.has(b));
      this.spawn(free.length ? free[this.random() * free.length | 0] : 'Полоз', this.random() * COLORS.length | 0, true);
    }
    if (bots.length > want) {      // лишний бот уходит, самый маленький
      bots.sort((a, b) => a.mass - b.mass);
      this.remove(bots[0]);
    }
  }
  remove(s) { if (this.snakes.delete(s.id)) this.events.push({ t: 'leave', id: s.id }); }

  kill(s, by) {
    if (!this.snakes.delete(s.id)) return;
    this.events.push({ t: 'die', id: s.id, by: by ? by.id : 0, x: s.x, y: s.y, mass: Math.floor(s.mass), kills: s.kills });
    if (by) by.kills++;
    const len = Math.min(bodyLength(s.mass), s.pts[s.pts.length - 1].d), n = Math.max(4, Math.min(60, Math.round(len / 11)));
    const each = Math.max(2, s.mass * 0.75 / n);
    for (let i = 0; i < n; i++) {
      const p = s.pts[Math.round((s.pts.length - 1) * (1 - i / n))];
      this.addFood(p.x + (this.random() - .5) * 8, p.y + (this.random() - .5) * 8, each);
    }
  }

  tick() {
    this.tickNo++;
    const all = [...this.snakes.values()], dt = TICK / 1000;
    for (const s of all) if (s.bot && (this.tickNo + s.id) % 4 === 0) this.think(s, all);
    for (const s of all) {
      if (s.orphan && ++s.orphan > ORPHAN_TICKS) { this.remove(s); continue; }
      s.boosting = s.boost && s.mass > START_MASS + 2;
      if (s.boosting) {
        s.mass -= 7 * dt; s.burn += 7 * dt;
        if (s.burn > 2) { s.burn -= 2; this.addFood(s.pts[0].x, s.pts[0].y, 1); }
      }
      move(s, s.target, s.boosting ? BOOST : SPEED, bodyRadius(s.mass), this.streets, dt);
      s.x = q(s.x); s.y = q(s.y);
      pushPoint(s, s.x, s.y);
    }
    this.crashes([...this.snakes.values()]);
    for (const s of this.snakes.values()) {
      const R = bodyRadius(s.mass) + 9;
      for (const f of this.food.values()) {
        const dx = f.x - s.x, dy = f.y - s.y;
        if (dx < R && dx > -R && dx * dx + dy * dy < R * R) { this.food.delete(f.id); this.eaten.push([f.id, s.id]); s.mass += f.v; }
      }
    }
    while (this.food.size < FOOD) this.scatter();
    if (this.tickNo % 20 === 0) this.fillBots();
    return this.flush();
  }

  crashes(all) {
    const hit = new Map(), safe = s => this.tickNo - s.born < SAFE_TICKS;
    for (const s of all) {
      if (safe(s)) continue;
      const r = bodyRadius(s.mass);
      for (const o of all) {
        if (o === s || safe(o) || hit.has(s)) continue;
        const R = (r * 0.6 + bodyRadius(o.mass) * 0.9) ** 2, p = o.pts, end = p[p.length - 1].d + Math.hypot(o.x - p[p.length - 1].x, o.y - p[p.length - 1].y) - bodyLength(o.mass);
        let prev = o;
        for (let i = p.length - 1; i >= 0; i--) {
          if (Math.abs(p[i].x - s.x) < 40 && Math.abs(p[i].y - s.y) < 40 && segDist2(s.x, s.y, prev, p[i]) < R) { hit.set(s, o); break; }
          if (p[i].d < end) break;
          prev = p[i];
        }
      }
    }
    for (const [s, o] of hit) {
      // лоб в лоб: выживает тот, кто заметно больше
      if (hit.get(o) === s && s.mass > o.mass * 1.1) continue;
      this.kill(s, o);
    }
  }

  think(s, all) {
    const r = this.random;
    let food = null, best = 0;
    for (const f of this.food.values()) {
      const d = Math.hypot(f.x - s.x, f.y - s.y);
      if (d > 160) continue;
      const v = f.v / (d + 25); if (v > best) { best = v; food = f; }
    }
    const near = [];
    for (const o of all) if (o !== s && this.snakes.has(o.id)) {
      for (let i = 0; i < o.pts.length; i++) { const p = o.pts[i]; if (Math.abs(p.x - s.x) < 95 && Math.abs(p.y - s.y) < 95) near.push(p); }
      near.push({ x: o.x + Math.cos(o.a) * 18, y: o.y + Math.sin(o.a) * 18 });
    }
    const fa = food ? Math.atan2(food.y - s.y, food.x - s.x) : 0;
    let top = -1e9, danger = false;
    for (let i = 0; i < 16; i++) {
      const a = s.a + (i - 8) * Math.PI / 8, c = Math.cos(a), n = Math.sin(a);
      let free = 0;
      while (free < 84 && this.streets.at(s.x + c * (free + 12), s.y + n * (free + 12)) > 3) free += 12;
      let clear = 95;
      for (const p of near) {
        const dx = p.x - s.x, dy = p.y - s.y, al = dx * c + dy * n;
        if (al > 0 && al < clear && Math.abs(dx * n - dy * c) < 15) clear = al;
      }
      if (i === 8 && clear < 60) danger = true;
      let v = Math.min(free, clear) + (clear < 45 ? -120 : 0) - Math.abs(wrap(a - s.a)) * 14 + r() * 14;
      if (food) v += Math.cos(a - fa) * (food.v > 1 ? 60 : 32);
      if (v > top) { top = v; s.target = a; }
    }
    s.boost = !danger && s.mass > 40 && !!food && food.v > 2 && r() < 0.6;
  }

  // ---- то, что уходит игрокам ----
  pack(s) {
    const pts = []; for (const p of s.pts) pts.push(p.x, p.y);
    return { id: s.id, name: s.name, color: s.color, bot: s.bot, x: s.x, y: s.y, a: +s.a.toFixed(4), mass: +s.mass.toFixed(1), kills: s.kills, pts };
  }
  state() {
    const food = []; for (const f of this.food.values()) food.push(f.id, f.x, f.y, f.v);
    return { t: 'state', map: this.map.id, tick: this.tickNo, snakes: [...this.snakes.values()].map(s => this.pack(s)), food };
  }
  // Возвращает [события | null, двоичный снимок]
  flush() {
    const ev = this.events.length ? { t: 'ev', list: this.events } : null, n = this.snakes.size;
    const buf = new ArrayBuffer(10 + n * 11 + this.eaten.length * 3 + this.added.length * 7), v = new DataView(buf);
    v.setUint32(0, this.tickNo); v.setUint16(4, n); v.setUint16(6, this.eaten.length); v.setUint16(8, this.added.length);
    let o = 10;
    for (const s of this.snakes.values()) {
      v.setUint8(o, s.id); v.setUint16(o + 1, Math.round(s.x * 10)); v.setUint16(o + 3, Math.round(s.y * 10));
      v.setInt16(o + 5, Math.round(s.a * 10000)); v.setUint16(o + 7, Math.min(65535, Math.round(s.mass)));
      v.setUint16(o + 9, (s.boosting ? 1 : 0) | (this.tickNo - s.born < SAFE_TICKS ? 2 : 0) | (s.orphan ? 4 : 0) | s.kills << 3); o += 11;
    }
    for (const [f, s] of this.eaten) { v.setUint16(o, f); v.setUint8(o + 2, s); o += 3; }
    for (const f of this.added) { v.setUint16(o, f.id); v.setUint16(o + 2, Math.round(f.x * 10)); v.setUint16(o + 4, Math.round(f.y * 10)); v.setUint8(o + 6, f.v); o += 7; }
    this.events = []; this.eaten = []; this.added = [];
    return [ev, buf];
  }
}
export function readSnapshot(buf) {
  const v = new DataView(buf), out = { tick: v.getUint32(0), snakes: [], eaten: [], added: [] };
  let o = 10;
  for (let i = v.getUint16(4); i--; o += 11) {
    const f = v.getUint16(o + 9);
    out.snakes.push({ id: v.getUint8(o), x: v.getUint16(o + 1) / 10, y: v.getUint16(o + 3) / 10, a: v.getInt16(o + 5) / 10000,
      mass: v.getUint16(o + 7), boosting: !!(f & 1), safe: !!(f & 2), orphan: !!(f & 4), kills: f >> 3 });
  }
  for (let i = v.getUint16(6); i--; o += 3) out.eaten.push([v.getUint16(o), v.getUint8(o + 2)]);
  for (let i = v.getUint16(8); i--; o += 7) out.added.push({ id: v.getUint16(o), x: v.getUint16(o + 2) / 10, y: v.getUint16(o + 4) / 10, v: v.getUint8(o + 6) });
  return out;
}

// Соединение одного зрителя или игрока с игрой; одинаково для Wi-Fi и для одиночной версии.
// send получает строку JSON или ArrayBuffer.
export class Room {
  constructor(map, opt = {}) { this.opt = { bots: 8, ...opt }; this.peers = new Set(); this.setMap(map); }
  setMap(map) {
    this.game = new Game(map, this.opt);
    for (const p of this.peers) { p.snake = null; p.send(JSON.stringify(this.game.state())); }
  }
  connect(send, token = '') {
    const p = { send, token, snake: null };
    this.peers.add(p);
    send(JSON.stringify(this.game.state()));
    if (token) for (const s of this.game.snakes.values()) if (s.orphan && s.token === token) {
      s.orphan = 0; p.snake = s; send(JSON.stringify({ t: 'you', id: s.id }));
    }
    return p;
  }
  message(p, m) {
    if (!m || typeof m !== 'object') return;
    const alive = p.snake && this.game.snakes.get(p.snake.id) === p.snake;
    if (m.t === 'in' && alive) {
      if (Number.isFinite(m.a)) p.snake.target = wrap(m.a);
      p.snake.boost = !!m.b;
    } else if (m.t === 'play' && !alive) {
      const name = String(m.name ?? '').replace(/[\p{C}<>]/gu, '').trim().slice(0, 14) || 'Игрок';
      const s = this.game.spawn(name, COLORS[m.color] ? m.color | 0 : 0);
      if (!s) return p.send(JSON.stringify({ t: 'full' }));
      s.token = p.token; p.snake = s;
      p.send(JSON.stringify({ t: 'you', id: s.id }));
    } else if (m.t === 'ping') p.send(JSON.stringify({ t: 'pong', at: m.at }));
  }
  disconnect(p) {
    this.peers.delete(p);
    if (p.snake && this.game.snakes.get(p.snake.id) === p.snake) { p.snake.orphan = 1; p.snake.boost = false; }
  }
  tick() {
    const [ev, buf] = this.game.tick(), txt = ev && JSON.stringify(ev);
    for (const p of this.peers) { if (txt) p.send(txt); p.send(buf); }
  }
}
