import { COLORS, Room, TICK } from './sim.js';
import { World } from './world.js';
import { drawFood, drawSnake } from './draw.js';

const $ = id => document.getElementById(id), now = () => performance.now();
const store = { get(k) { try { return localStorage.getItem('snake.' + k); } catch { return null; } }, set(k, v) { try { localStorage.setItem('snake.' + k, v); } catch { /* приватный режим */ } } };
const MAPS = [['center', 'Центр'], ['zachagansk', 'Зачаганск'], ['new', 'Новая часть']];
const solo = document.documentElement.hasAttribute('data-solo');   // версия без сервера, только с ботами
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- звук ----
let audio = null, muted = store.get('mute') === '1';
function beep(f0, f1, len, vol = .12, type = 'triangle') {
  if (!audio || muted) return;
  const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + len); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + len);
}
function wakeAudio() { try { audio ??= new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch { /* без звука */ } }
const buzz = p => { try { navigator.vibrate?.(p); } catch { /* нет вибрации */ } };
$('mute').classList.toggle('off', muted);
$('mute').onclick = () => { muted = !muted; store.set('mute', muted ? '1' : '0'); $('mute').classList.toggle('off', muted); };

// ---- связь ----
let send = () => {}, world = null, myId = 0, playing = false, wantPlay = false, queue = Promise.resolve();
const maps = new Map();
async function getMap(id) {
  if (!maps.has(id)) { const r = await fetch(`maps/${id}.json`); if (!r.ok) throw new Error('map ' + r.status); maps.set(id, await r.json()); }
  return maps.get(id);
}
// Сообщения обрабатываются строго по порядку: пока грузится карта, остальные ждут.
let busy = false; const waiting = [];
async function receive(data) {
  waiting.push(data); if (busy) return; busy = true;
  while (waiting.length) { const d = waiting.shift(); if (typeof d === 'string') { const r = onMessage(JSON.parse(d)); if (r) await r; } else onSnapshot(d); }
  busy = false;
}
let room = null, soloTimer = 0;
async function startSolo(id) {
  const map = await getMap(id);
  if (room) { playing = false; myId = 0; room.setMap(map); return; }
  room = new Room(map, { bots: 9 });
  let last = now();
  const peer = room.connect(d => receive(d)); send = m => room.message(peer, m);
  soloTimer = setInterval(() => { let n = 0; while (now() - last >= TICK && n++ < 5) { last += TICK; room.tick(); } if (now() - last > 500) last = now(); }, TICK / 2);
}
function startNet() {
  let token; try { token = sessionStorage.getItem('snake.token'); if (!token) sessionStorage.setItem('snake.token', token = Math.random().toString(36).slice(2) + Date.now().toString(36)); } catch { token = Math.random().toString(36).slice(2); }
  let ws, heard = now();
  const open = () => {
    ws = new WebSocket(`ws${location.protocol === 'https:' ? 's' : ''}://${location.host}/ws?token=${token}`); ws.binaryType = 'arraybuffer'; heard = now();
    const mine = ws;
    ws.onmessage = e => { if (mine !== ws) return; heard = now(); $('lost').hidden = true; receive(e.data); };
    ws.onclose = () => { if (mine !== ws) return; $('lost').hidden = false; $('play').disabled = true; setTimeout(() => { if (mine === ws) open(); }, 800); };
  };
  send = m => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
  setInterval(() => { send({ t: 'ping', at: now() }); if (now() - heard > 5000) { const w = ws; heard = now(); w.close(); w.onclose?.(); } }, 1000);
  open();
}

async function onMessage(m) {
  if (m.t === 'state') {
    const map = await getMap(m.map); await document.fonts?.load('500 9px Rubik', 'Улица').catch(() => {});
    if (playing) { playing = false; home(''); }
    world = new World(map, m); myId = 0; mini = null; cam.init = false; parts.length = 0;
    $('play').disabled = false; $('play').textContent = 'Играть';
  } else if (m.t === 'you') { myId = m.id; adopt(); }
  else if (m.t === 'ev') m.list.forEach(event);
  else if (m.t === 'pong' && world) { const r = now() - m.at; world.rtt += (Math.min(300, r) - world.rtt) * .2; }
  else if (m.t === 'full') { $('hint').textContent = 'Все места заняты, попробуй чуть позже.'; }
}
function adopt() {
  const s = world?.snakes.get(myId); if (!s || playing) return;
  world.me = s; playing = true; aim = s.a; s.hist.length || s.hist.push({ t: world.tick * TICK, x: s.x, y: s.y, a: s.a });
  world.off ??= world.tick * TICK - now();
  world.inputs = [{ t: 0, a: aim, b: false }]; $('home').hidden = true; $('hud').hidden = false; cam.x = s.x; cam.y = s.y; beep(300, 700, .25);
}
function event(e) {
  if (!world) return;
  if (e.t === 'spawn') { world.add(e.s); if (e.s.id === myId) adopt(); }
  else if (e.t === 'leave') { world.snakes.delete(e.id); if (e.id === myId) lose(null, 0, 0); }
  else if (e.t === 'die') {
    const s = world.snakes.get(e.id), by = world.snakes.get(e.by); if (!s) return;
    world.snakes.delete(e.id); burst(s);
    if (e.id === myId) lose(by, e.mass, e.kills);
    else if (by && by === world.me) { feed(`Есть! ${s.name} у тебя в хвосте`, true); beep(400, 1200, .35, .2, 'square'); buzz([30, 40, 60]); }
    else if (by && (!by.bot || !s.bot)) feed(`${by.name} побеждает: ${s.name}`);
  }
}
function onSnapshot(buf) {
  if (!world) return;
  const got = world.snapshot(buf, now());
  if (got.length) { const v = Math.max(...got.map(f => f.v)); beep(v > 1 ? 520 : 420, v > 1 ? 900 : 620, .08, .07); }
}
function lose(by, mass, kills) {
  playing = false; world.me = null; myId = 0; release(); beep(300, 60, .6, .2, 'sawtooth'); buzz(200);
  const w = world;
  setTimeout(() => { if (!playing && world === w) home(by ? `Победа за соперником: ${by.name}` : 'Игра закончилась', mass, kills); }, 900);
}
function home(text, mass, kills) {
  $('hud').hidden = true; $('home').hidden = false; $('result').replaceChildren(); $('result').hidden = !text;
  if (text) {
    const b = document.createElement('b'); b.textContent = mass; const t = document.createElement('span'); t.textContent = `${text}. Побед: ${kills}`; $('result').append(b, t);
    $('hint').hidden = true; $('intro').hidden = !solo && !!text; $('play').textContent = 'Ещё раз';
    if (solo) { $('name').hidden = $('colors').hidden = true; }
  }
}
function feed(text, big) { const p = document.createElement('p'); p.textContent = text; if (big) p.className = 'big'; $('feed').append(p); while ($('feed').children.length > 3) $('feed').firstChild.remove(); setTimeout(() => p.remove(), 3200); }

// ---- главный экран ----
let color = +(store.get('color') ?? Math.floor(Math.random() * COLORS.length)) % COLORS.length || 0;
$('name').value = store.get('name') || '';
const pick = (box, i) => [...box.children].forEach((b, k) => b.setAttribute('aria-checked', k === i));
COLORS.forEach((c, i) => {
  const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-label', 'Цвет ' + (i + 1)); b.style.setProperty('--c', c); b.append(document.createElement('i'));
  b.onclick = () => { color = i; store.set('color', i); pick($('colors'), i); }; $('colors').append(b);
});
pick($('colors'), color);
if (solo) {
  $('maps').hidden = false;
  MAPS.forEach(([id, title], i) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'radio'); b.textContent = title; b.onclick = () => { pick($('maps'), i); $('play').disabled = true; startSolo(id).catch(fail); }; $('maps').append(b); });
  pick($('maps'), 0);
}
$('form').onsubmit = e => {
  e.preventDefault(); wakeAudio(); $('name').blur(); store.set('name', $('name').value.trim());
  if (!solo && matchMedia('(pointer: coarse)').matches) document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
  send({ t: 'play', name: $('name').value, color });
};
const fail = () => { $('play').textContent = 'Не удалось загрузить карту'; };

// ---- управление: палец в любом месте экрана ----
let aim = 0, boostOn = false, stick = null, lastSent = 0, sentA = 9, sentB = false; const keys = new Set(), boosters = new Set();
function steer() {
  const b = boosters.size > 0 || keys.has(' ') || keys.has('Shift');
  if (b !== boostOn) { boostOn = b; $('boost').classList.toggle('on', b); }
  let x = 0, y = 0; if (keys.has('ArrowLeft') || keys.has('KeyA')) x--; if (keys.has('ArrowRight') || keys.has('KeyD')) x++; if (keys.has('ArrowUp') || keys.has('KeyW')) y--; if (keys.has('ArrowDown') || keys.has('KeyS')) y++;
  if (x || y) aim = Math.atan2(y, x);
}
function flushInput(t) {
  if (!playing || !world?.me) return;
  const changed = Math.abs(Math.atan2(Math.sin(aim - sentA), Math.cos(aim - sentA))) > .02 || boostOn !== sentB;
  if ((changed && t - lastSent > 33) || t - lastSent > 500) { lastSent = t; sentA = aim; sentB = boostOn; world.input(aim, boostOn, t); send({ t: 'in', a: +aim.toFixed(3), b: boostOn }); }
}
function release() { stick = null; boosters.clear(); keys.clear(); $('stick').hidden = true; steer(); }
const view = $('view');
view.addEventListener('pointerdown', e => {
  if (!playing) return; e.preventDefault();
  if (e.pointerType === 'mouse') { boosters.add(e.pointerId); steer(); return; }
  if (stick) { boosters.add(e.pointerId); steer(); return; }
  stick = { id: e.pointerId, x: e.clientX, y: e.clientY }; $('stick').hidden = false; placeStick(e.clientX, e.clientY);
});
function placeStick(x, y) { $('stick').style.left = stick.x + 'px'; $('stick').style.top = stick.y + 'px'; $('stick').firstChild.style.transform = `translate(${x - stick.x}px,${y - stick.y}px)`; }
addEventListener('pointermove', e => {
  if (!playing) return;
  if (e.pointerType === 'mouse' && e.target === view) { aim = Math.atan2(e.clientY - innerHeight / 2, e.clientX - innerWidth / 2); return; }
  if (!stick || e.pointerId !== stick.id) return;
  const dx = e.clientX - stick.x, dy = e.clientY - stick.y, d = Math.hypot(dx, dy);
  if (d > 46) { stick.x += dx * (1 - 46 / d); stick.y += dy * (1 - 46 / d); }
  if (d > 9) aim = Math.atan2(dy, dx);
  placeStick(e.clientX, e.clientY);
});
const up = e => { boosters.delete(e.pointerId); if (stick?.id === e.pointerId) { stick = null; $('stick').hidden = true; } steer(); };
addEventListener('pointerup', up); addEventListener('pointercancel', up);
$('boost').addEventListener('pointerdown', e => { e.preventDefault(); boosters.add(e.pointerId); steer(); });
addEventListener('keydown', e => { if (!playing) return; keys.add(e.key === ' ' || e.key === 'Shift' ? e.key : e.code); steer(); if (e.key === ' ' || e.key.startsWith('Arrow')) e.preventDefault(); });
addEventListener('keyup', e => { keys.delete(e.key === ' ' || e.key === 'Shift' ? e.key : e.code); steer(); });
addEventListener('blur', release);
for (const n of ['touchmove', 'gesturestart', 'dblclick', 'contextmenu']) document.addEventListener(n, e => { if (playing) e.preventDefault(); }, { passive: false });

// ---- кадр ----
const g = view.getContext('2d', { alpha: false }), cam = { x: 0, y: 0, s: 1, span: 250, init: false }, parts = [];
let dpr = 1, W = 0, H = 0, mini = null, prev = now(), nextHud = 0;
function resize() { dpr = Math.min(2.5, devicePixelRatio || 1); W = view.width = Math.round(innerWidth * dpr); H = view.height = Math.round(innerHeight * dpr); }
addEventListener('resize', resize); resize();
function burst(s) {
  if (calm) return; const t = now();
  for (let i = s.pts.length - 1, n = 0; i >= 0 && n < 40; i -= 2, n++) parts.push({ x: s.pts[i].x, y: s.pts[i].y, a: i * 2.4, c: COLORS[s.color], t });
}
function frame() {
  requestAnimationFrame(frame);
  const t = now(), dt = Math.min(100, t - prev); prev = t;
  if (!world || world.off === null) return;
  flushInput(t);
  const list = [...world.snakes.values()].sort((a, b) => b.mass - a.mass), leader = list[0], paths = list.map(s => world.path(s, t, dt));
  const eye = world.me || (playing ? null : leader);
  if (eye) {
    const k = world.me || !cam.init ? 1 : 1 - Math.exp(-dt / 500); cam.x += (eye.rx - cam.x) * k; cam.y += (eye.ry - cam.y) * k;
    const span = 225 + Math.min(110, Math.sqrt(eye.mass) * 4.5) + (eye.boosting && world.me ? 18 : 0); cam.span += (span - cam.span) * (cam.init ? 1 - Math.exp(-dt / 700) : 1); cam.init = true;
  }
  cam.s = Math.min(W, H * 1.2, W * .5 + H * .5) / cam.span;
  world.city.draw(g, cam, W, H);
  world.flying = world.flying.filter(f => t - f.t < 130);
  drawFood(g, cam, W, H, world.food, world.flying, t);
  g.save(); g.translate(W / 2, H / 2); g.scale(cam.s, cam.s); g.translate(-cam.x, -cam.y);
  const hw = W / 2 / cam.s + 20, hh = H / 2 / cam.s + 20;
  for (let i = list.length - 1; i >= 0; i--) {
    const p = paths[i]; let seen = false; for (let j = 0; j < p.length && !seen; j += 2) seen = Math.abs(p[j] - cam.x) < hw && Math.abs(p[j + 1] - cam.y) < hh;
    if (seen) drawSnake(g, list[i], p, t, { leader: list[i] === leader && list.length > 1, name: list[i] !== world.me, font: 13 * dpr / cam.s });
  }
  for (let i = parts.length; i--;) {
    const p = parts[i], u = (t - p.t) / 600; if (u >= 1) { parts.splice(i, 1); continue; }
    g.globalAlpha = 1 - u; g.fillStyle = p.c; g.beginPath(); g.arc(p.x + Math.cos(p.a) * u * 22, p.y + Math.sin(p.a) * u * 22, 4 * (1 - u) + 1, 0, 7); g.fill();
  }
  g.restore();
  if (playing && t > nextHud) { nextHud = t + 200; hud(list); }
}
function hud(list) {
  const me = world.me, at = list.indexOf(me), rows = list.slice(0, 5); if (at > 4) rows[4] = me;
  $('top').replaceChildren(...rows.map(s => {
    const li = document.createElement('li'), i = document.createElement('i'), n = document.createElement('span'), b = document.createElement('b');
    i.style.background = COLORS[s.color]; n.textContent = `${list.indexOf(s) + 1}. ${s.name}`; b.textContent = Math.floor(s.mass); if (s === me) li.className = 'me'; li.append(i, n, b); return li;
  }));
  if (me) { $('mass').textContent = Math.floor(me.mass); $('street').textContent = world.city.street(me.rx, me.ry); }
  const c = $('mini'), size = 122; if (!mini) { mini = world.city.mini(size * 2); c.width = mini.width; c.height = mini.height; c.style.width = mini.width / 2 + 'px'; c.style.height = mini.height / 2 + 'px'; }
  const m = c.getContext('2d'); m.clearRect(0, 0, c.width, c.height); m.drawImage(mini, 0, 0);
  for (const s of [...list].reverse()) { m.fillStyle = COLORS[s.color]; m.strokeStyle = s === me ? '#fff' : '#16262d'; m.lineWidth = s === me ? 4 : 2; m.beginPath(); m.arc(s.rx * mini.k, s.ry * mini.k, s === me ? 9 : 6, 0, 7); m.fill(); m.stroke(); }
}
window.snakeDebug = () => ({ world, playing, cam, aim: v => { aim = v; } });
if (solo) startSolo('center').catch(fail); else startNet();
requestAnimationFrame(frame);
