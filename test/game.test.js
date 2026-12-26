import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Game, Room, Streets, bodyLength, bodyRadius, move, pushPoint, readSnapshot } from '../public/js/sim.js';

const field = { id: 'field', w: 1000, h: 1000, names: [], roads: [[200, -1, 200, 500, 800, 500]], buildings: [], water: [], green: [], labels: [] };
const lay = (s, x, y, a, mass = 10) => {   // положить змейку прямой линией, головой в (x, y)
  const L = bodyLength(mass); s.mass = mass; s.a = s.target = a; s.x = x; s.y = y; s.born = -999; s.pts = [];
  for (let d = 0; d <= L; d += 5) s.pts.push({ x: x - Math.cos(a) * (L - d), y: y - Math.sin(a) * (L - d), d });
};
const dead = ev => (ev?.list || []).filter(e => e.t === 'die');

test('голова в чужой хвост: проигрывает тот, кто врезался', () => {
  const g = new Game(field, { bots: 0 }), a = g.spawn('A', 0), b = g.spawn('B', 1);
  lay(a, 500, 500, 0, 40); lay(b, 460, 470, Math.PI / 2);
  let d = []; for (let i = 0; i < 20 && !d.length; i++) d = dead(g.tick()[0]);
  assert.deepEqual(d.map(e => [e.id, e.by]), [[b.id, a.id]]);
  assert.equal(a.kills, 1);
  assert.ok([...g.food.values()].some(f => f.v > 1), 'из побеждённого выпала еда');
});
test('лоб в лоб: большой выживает, равные гибнут оба', () => {
  for (const [m, n] of [[200, 1], [100, 2]]) {
    const g = new Game(field, { bots: 0 }); g.food.clear();
    const a = g.spawn('A', 0), b = g.spawn('B', 1); lay(a, 470, 500, 0, m); lay(b, 530, 500, Math.PI, 100);
    let d = []; for (let i = 0; i < 20 && !d.length; i++) d = dead(g.tick()[0]);
    assert.equal(d.length, n); assert.ok(d.some(e => e.id === b.id));
  }
});
test('своё тело не убивает', () => {
  const g = new Game(field, { bots: 0 }), a = g.spawn('A', 0); lay(a, 500, 500, 0, 300);
  for (let i = 0; i < 200; i++) { a.target = a.a + 1.5; assert.equal(dead(g.tick()[0]).length, 0); }
});
test('только что появившаяся змейка неуязвима', () => {
  const g = new Game(field, { bots: 0 }), a = g.spawn('A', 0), b = g.spawn('B', 1);
  lay(a, 500, 500, 0, 40); lay(b, 470, 500, 1); b.born = g.tickNo;
  assert.equal(dead(g.tick()[0]).length, 0);
});
test('обрыв связи: змейка ждёт и возвращается к игроку', () => {
  const r = new Room(field, { bots: 0 }), got = [];
  const p = r.connect(() => {}, 'tok'); r.message(p, { t: 'play', name: 'A', color: 0 }); const id = p.snake.id;
  r.disconnect(p); for (let i = 0; i < 50; i++) r.tick();
  const p2 = r.connect(d => typeof d === 'string' && got.push(JSON.parse(d)), 'tok');
  assert.equal(p2.snake.id, id); assert.ok(got.some(m => m.t === 'you' && m.id === id));
  r.disconnect(p2); for (let i = 0; i < 200; i++) r.tick(); assert.equal(r.game.snakes.size, 0);
});
test('мусор от клиента не ломает игру', () => {
  const r = new Room(field, { bots: 0 }), p = r.connect(() => {});
  for (const m of [null, 5, [], {}, { t: 'in', a: 'x' }, { t: 'play', name: { a: 1 }, color: '__proto__' }, { t: 'in', a: 1e308 }, { t: 'in', a: null, b: 1 }]) r.message(p, m);
  r.tick(); assert.ok(Number.isFinite(p.snake.x) && p.snake.color === 0);
});
for (const id of ['center', 'zachagansk', 'new']) test(`карта ${id}: змейки не выходят с улиц, хвосты на телефоне и сервере совпадают`, () => {
  const map = JSON.parse(fs.readFileSync(new URL(`../public/maps/${id}.json`, import.meta.url)));
  const g = new Game(map, { bots: 9 }), copy = new Map();
  const add = p => { let d = 0; copy.set(p.id, { mass: p.mass, pts: [{ x: p.pts[0], y: p.pts[1], d }] }); };
  g.state().snakes.forEach(add);
  for (let i = 0; i < 1500; i++) {
    const [ev, buf] = g.tick();
    for (const e of ev?.list || []) e.t === 'spawn' ? add(e.s) : copy.delete(e.id);
    for (const n of readSnapshot(buf).snakes) { const c = copy.get(n.id); c.mass = n.mass; pushPoint(c, n.x, n.y); }
    for (const s of g.snakes.values()) assert.ok(g.streets.at(s.x, s.y) > bodyRadius(s.mass) - 4, 'змейка на улице');
  }
  for (const s of g.snakes.values()) for (const [i, k] of [[1, 1], [5, 5]]) {
    const a = s.pts.at(-i), b = copy.get(s.id).pts.at(-k); if (a && b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < .01);
  }
});
