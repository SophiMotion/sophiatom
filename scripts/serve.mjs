import {createServer} from 'node:http';
import {execFile} from 'node:child_process';
import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {createFlashStation} from './flash-station.mjs';

const root = path.resolve(fileURLToPath(new URL('../dist', import.meta.url)));
const mime = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.step': 'model/step', '.glb': 'model/gltf-binary', '.png': 'image/png', '.wasm': 'application/wasm'};
const stationMode = process.argv.includes('--station');
const port = Number(stationMode ? process.env.SERVO_STATION_PORT ?? 5191 : process.env.SERVO_STUDIO_PORT ?? 5186);
const station = stationMode ? createFlashStation(port) : null;
// The built desktop package runs without npm install, using the browser CAD worker.
let cad;
if (!stationMode) {
  try {
    const {createCadStation} = await import('./cad-station.mjs');
    cad = createCadStation(fileURLToPath(new URL('../', import.meta.url)));
  } catch (cause) {
    if (cause.code !== 'ERR_MODULE_NOT_FOUND') throw cause;
    console.info('Using browser CAD.');
  }
}
createServer(async (req, res) => {
  try {
    if (station && await station(req, res)) return;
    if (cad && await cad(req, res)) return;
    if (!cad && req.method === 'GET' && req.url === '/api/cad/status') {
      res.writeHead(200, {'Content-Type':'application/json'}).end('{"online":false}');
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
    const uri = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = path.resolve(root, '.' + (uri === '/' ? '/index.html' : uri));
    if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
    const info = await stat(file);
    if (!info.isFile()) { res.writeHead(404).end(); return; }
    res.writeHead(200, {'Content-Type': mime[path.extname(file)] ?? 'application/octet-stream', 'Content-Length': info.size, 'Cache-Control': 'no-cache'});
    if (req.method === 'HEAD') { res.end(); return; }
    const stream = createReadStream(file);
    stream.once('error', () => res.destroy());
    stream.pipe(res);
  } catch { res.writeHead(404).end('Not found'); }
}).listen(port, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${port}/${stationMode || process.argv.includes('--flash') ? '#motion?panel=station' : ''}`;
  process.stdout.write(`Servo Car Studio: ${url}\n`);
  if (process.argv.includes('--open') && process.platform === 'win32') {
    execFile('rundll32.exe', ['url.dll,FileProtocolHandler', url], {windowsHide: true});
  }
});
