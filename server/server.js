// Сервер змейки. Запуск: START.bat на Windows или «node server/server.js».
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Room, TICK } from '../public/js/sim.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const MAPS = ['center', 'zachagansk', 'new'];
const loadMap = id => JSON.parse(fs.readFileSync(path.join(root, 'maps', id + '.json'), 'utf8'));

const files = new Map();           // раздаём только то, что лежит в public
(function scan(dir, base) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) e.isDirectory() ? scan(path.join(dir, e.name), base + e.name + '/') : files.set(base + e.name, path.join(dir, e.name));
})(root, '/');

const room = new Room(loadMap('center'), { bots: 8 });
const local = req => /^(::1|(::ffff:)?127\.)/.test(req.socket.remoteAddress || '');

// Адреса компьютера в сети; виртуальные адаптеры и VPN в конце списка.
function addresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) for (const a of list) if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) {
    let rank = a.address.startsWith('192.168.') ? 0 : a.address.startsWith('10.') ? 1 : 2;
    if (/virtual|vmware|vbox|vethernet|wsl|hyper|docker|vpn|tun|tap|radmin|hamachi|zerotier/i.test(name)) rank += 10;
    else if (/wi-?fi|wlan|беспровод/i.test(name)) rank -= 1;
    out.push({ ip: a.address, name, rank });
  }
  return out.sort((a, b) => a.rank - b.rank);
}

const server = http.createServer((req, res) => {
  let p; try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { p = ''; }
  if (p === '/api/info' && local(req)) {
    res.writeHead(200, { 'content-type': TYPES['.json'], 'cache-control': 'no-store' });
    return res.end(JSON.stringify({ port, addresses: addresses(), map: room.game.map.id, bots: room.opt.bots }));
  }
  const f = files.get(p === '/' ? '/index.html' : p);
  if (!f || (req.method !== 'GET' && req.method !== 'HEAD')) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('Нет такой страницы'); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(f).on('error', () => res.destroy()).pipe(res);
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 1024, perMessageDeflate: false });
wss.on('error', () => {});         // занятый порт обрабатывает сам server
wss.on('connection', (ws, req) => {
  const owner = local(req), token = new URL(req.url, 'http://x').searchParams.get('token') || '';
  req.socket.setNoDelay(true);
  const peer = room.connect(d => {
    if (ws.readyState !== 1) return;
    if (ws.bufferedAmount > 1e6) return ws.terminate();   // телефон давно не отвечает
    ws.send(d);
  }, token.slice(0, 64));
  let n = 0; const calm = setInterval(() => { n = 0; }, 1000);
  ws.on('message', (d, bin) => {
    if (bin || ++n > 100) return;
    let m; try { m = JSON.parse(d.toString()); } catch { return; }
    if (m?.t === 'host') {         // настройки меняет только сам компьютер
      if (!owner) return;
      if (MAPS.includes(m.map) && m.map !== room.game.map.id) room.setMap(loadMap(m.map));
      if (Number.isInteger(m.bots) && m.bots >= 0 && m.bots <= 12) { room.opt.bots = m.bots; room.game.total = m.bots; }
    } else room.message(peer, m);
  });
  ws.on('close', () => { clearInterval(calm); room.disconnect(peer); });
  ws.on('error', () => {});
});

let last = performance.now();
setInterval(() => {
  const now = performance.now(); let n = 0;
  while (now - last >= TICK && n++ < 5) { last += TICK; room.tick(); }
  if (now - last > 500) last = now;
}, 10);

let port = Number(process.env.PORT) || 8080, tries = 0;
server.on('error', e => {
  if ((e.code === 'EADDRINUSE' || e.code === 'EACCES') && tries++ < 20) { port++; server.listen(port); return; }
  console.log('Не удалось запустить сервер: ' + e.message); process.exitCode = 1; process.exit();
});
server.on('listening', () => {
  const a = addresses();
  console.log('\n  УРАЛЬСКАЯ ЗМЕЙКА: сервер работает\n');
  if (a.length) console.log(`  Адрес для телефонов: http://${a[0].ip}:${port}\n`); else console.log('  Компьютер не подключён к сети. Подключи его к Wi-Fi и запусти START.bat снова.\n');
  console.log('  Телефоны должны быть в том же Wi-Fi, что и этот компьютер.');
  console.log('  Если Windows спросит про доступ к сети, отметь обе галочки и нажми «Разрешить».');
  console.log('  Не закрывай это окно, пока идёт игра.\n');
  if (process.platform === 'win32' && !process.env.NO_BROWSER) spawn('cmd', ['/c', 'start', '', `http://localhost:${port}/host.html`], { stdio: 'ignore', windowsHide: true }).on('error', () => {});
});
server.listen(port);
