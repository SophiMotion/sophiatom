import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {constants} from 'node:fs';
import {access, mkdtemp, readFile, rmdir, unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {buildCadPreview} from './cad-mesh.mjs';
import {cadStepFilename, validateCadValues} from '../src/makerCad.mjs';

async function localJSON(request) {
  const type = request.headers['content-type']?.split(';')[0];
  const host = request.headers.host ?? '';
  if (type !== 'application/json' || !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)
    || request.headers.origin !== 'http://' + host) {
    throw new Error('REQUEST_ORIGIN');
  }
  let body = '';
  for await (const chunk of request) {
    if (body.length + chunk.length > 2048) throw new RangeError('CAD_PARAMETER_LIMIT');
    body += chunk;
  }
  return JSON.parse(body);
}

const json = (response, status, payload) => {
  response.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'});
  response.end(JSON.stringify(payload));
};

function runKernel(python, program, source, destination, values) {
  return new Promise((resolve, reject) => {
    const child = execFile(python, [program, source, destination], {timeout: 160_000, windowsHide: true}, (error, _, stderr) => {
      if (!error) {resolve(); return;}
      const line = stderr.trim().split(/\r?\n/).at(-1);
      if (line?.startsWith('{"error"')) {
        try { reject(Object.assign(new Error('CAD_GEOMETRY'), JSON.parse(line))); return; }
        catch { /* Fall back to reporting the subprocess failure below. */ }
      }
      if (error.killed) { reject(new Error('CAD_TIMEOUT')); return; }
      console.error('Local CAD subprocess failed:', stderr || error.message);
      reject(new Error('CAD_EXPORT_FAILED'));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(values));
  });
}

export function createCadStation(project) {
  const executable = process.platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python'];
  const python = path.join(project, '.cad-venv', ...executable);
  const program = path.join(project, 'cad', 'makerfair.py');
  const source = path.join(project, 'public', 'model', cadStepFilename);
  const assets = new Map();
  let busy = false;
  const isOnline = () => access(python, constants.F_OK).then(() => true, () => false);

  return async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    if (url.pathname === '/api/cad/status' && request.method === 'GET') {
      json(response, 200, {online: await isOnline()});
      return true;
    }

    const file = url.pathname.match(/^\/api\/cad\/([0-9a-f-]{36})\/car\.(glb|step)$/);
    if (file && ['GET', 'HEAD'].includes(request.method)) {
      const data = assets.get(file[1])?.[file[2]];
      if (!data) json(response, 404, {error: 'CAD_RESULT_EXPIRED'});
      else {
        response.writeHead(200, {
          'Content-Type': file[2] === 'glb' ? 'model/gltf-binary' : 'model/step',
          'Content-Length': data.length,
          ...(file[2] === 'step' && {'Content-Disposition': 'attachment; filename="' + cadStepFilename + '"'}),
          'Cache-Control': 'no-store',
        });
        response.end(request.method === 'GET' ? data : undefined);
      }
      return true;
    }

    if (url.pathname !== '/api/cad' || request.method !== 'POST') return false;
    let values;
    try { values = validateCadValues(await localJSON(request)); }
    catch (error) {
      json(response, error.message === 'REQUEST_ORIGIN' ? 403 : 400, {error: error.message});
      return true;
    }
    if (busy) { json(response, 409, {error: 'CAD_BUSY'}); return true; }
    busy = true;
    let directory;
    let destination;
    try {
      if (!await isOnline()) { json(response, 503, {error: 'CAD_OFFLINE'}); return true; }
      const id = randomUUID();
      directory = await mkdtemp(path.join(tmpdir(), 'servo-car-cad-'));
      destination = path.join(directory, cadStepFilename);
      await runKernel(python, program, source, destination, values);
      const step = await readFile(destination);
      if (!step.subarray(0, 13).toString().startsWith('ISO-10303-21;')) {
        throw new Error('CAD_EXPORT_FAILED');
      }
      const {glb, parts, wheels} = await buildCadPreview(step);
      assets.set(id, {glb, step});
      if (assets.size > 3) assets.delete(assets.keys().next().value);
      json(response, 200, {parts, wheels, values,
        glbUrl: '/api/cad/' + id + '/car.glb', stepUrl: '/api/cad/' + id + '/car.step'});
    } catch (error) {
      if (error.error) json(response, 422, {error: error.error, detail: error.detail});
      else {
        console.error('CAD export:', error.message);
        json(response, error.message === 'CAD_TIMEOUT' ? 504 : 500, {
          error: error.message === 'CAD_TIMEOUT' ? error.message : 'CAD_EXPORT_FAILED',
        });
      }
    } finally {
      if (destination) await unlink(destination).catch(() => {});
      if (directory) await rmdir(directory).catch(() => {});
      busy = false;
    }
    return true;
  };
}

