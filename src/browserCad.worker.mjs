import {OcctKernel} from 'occt-wasm';
import createModule from 'occt-wasm/dist/occt-wasm.js';
import {buildBrowserAssembly, exportBrowserStep, mountedAttachment, openStockCad} from './browserCadGeometry.mjs';

let session;
let current;

async function init({wasm, source, preview}) {
  let kernel;
  try {
    // Emscripten still resolves a URL even with in-memory bytes. A blob worker has no relative base.
    kernel = await OcctKernel.init({createModule: options => createModule({...options, locateFile: name => name}), wasm});
    const signature = new Uint8Array(source, 0, 2);
    const data = new Response(source);
    const step = signature[0] === 0x1f && signature[1] === 0x8b
      ? await new Response(data.body.pipeThrough(new DecompressionStream('gzip'))).text()
      : await data.text();
    const stock = openStockCad(kernel, step, {preview});
    return {kernel, stock, checkpoint: kernel.checkpoint()};
  } catch (error) {
    kernel?.[Symbol.dispose]();
    throw Object.assign(new Error('CAD_BROWSER_UNAVAILABLE'), {cause: error, detail: error.message});
  }
}

function coordinates([x, y, z]) {
  return [x, z, -y];
}

function toViewport(array, scale) {
  for (let i = 0; i < array.length; i += 3) {
    const y = array[i + 1];
    array[i] *= scale;
    array[i + 1] = array[i + 2] * scale;
    array[i + 2] = -y * scale;
  }
}

function preview(kernel, parts, manifest) {
  const meshes = {};
  const shifts = {};
  const wheelCenters = new Map();
  const transfers = [];
  let nextPart = 0;
  const previewParts = manifest.parts.map(part => {
    const name = part.path.split('›').at(-1).trim().replace(/:\d+$/, '');
    if (name.startsWith('3D_PCB') && parts[nextPart]?.kind !== name) return part;
    const cadPart = parts[nextPart++];
    if (name !== cadPart?.kind) throw new Error('CAD_EXPORT_FAILED');

    let min, max;
    if (cadPart.rebuilt) {
      const shape = kernel.located(cadPart.shape, cadPart.matrix);
      const {xmin, xmax, ymin, ymax, zmin, zmax} = kernel.getBoundingBox(shape);
      min = coordinates([xmin, ymax, zmin]);
      max = coordinates([xmax, ymin, zmax]);
      const {positions, normals, indices} = kernel.tessellate(shape, {linearDeflection: .06, angularDeflection: .3});
      toViewport(positions, .001);
      toViewport(normals, 1);
      meshes[part.id] = {positions, normals, indices};
      transfers.push(positions.buffer, normals.buffer, indices.buffer);
      wheelCenters.set(part.id, min.map((limit, axis) => (limit + max[axis]) / 2));
    } else if (cadPart.shift.some(value => value)) {
      const shift = coordinates(cadPart.shift);
      // The two mirrored servos have opposite instance order in the GLB and STEP.
      if (name === 'Mini_servo') shift[0] = Math.sign(part.min[0] + part.max[0]) * Math.abs(shift[0]);
      shifts[part.id] = shift;
      min = part.min.map((limit, axis) => limit + shift[axis]);
      max = part.max.map((limit, axis) => limit + shift[axis]);
    } else {
      return part;
    }
    return {...part, min, max};
  });
  const wheels = manifest.wheels.map(wheel => {
    const id = wheel.parts[0];
    const center = wheelCenters.get(id) ?? wheel.center.map((value, axis) => value + (shifts[id]?.[axis] ?? 0));
    return {...wheel, center};
  });
  return {result: {parts: previewParts, wheels, cadMeshes: meshes, cadShifts: shifts}, transfers};
}

self.onmessage = async ({data: {type, values, manifest, assets, attachments}}) => {
  try {
    const {kernel, stock, checkpoint} = await (session ??= init(assets));
    const key = JSON.stringify(values);
    if (current?.key !== key) {
      kernel.releaseSince(checkpoint);
      current = null;
      current = {key, parts: buildBrowserAssembly(kernel, stock, values)};
    }
    if (type === 'download') {
      if (stock.length !== 18) throw new Error('CAD_EXPORT_FAILED');
      const temp = kernel.checkpoint();
      try {
        const mounted = attachments.map(({id, step}) => mountedAttachment(kernel, id, step, values));
        const parts = [...current.parts, ...mounted];
        const step = exportBrowserStep(kernel, parts);
        if (!step.startsWith('ISO-10303-21;')) throw new Error('CAD_EXPORT_FAILED');
        const bytes = new TextEncoder().encode(step);
        self.postMessage({result: bytes}, [bytes.buffer]);
      } finally {
        kernel.releaseSince(temp);
      }
    } else {
      const temp = kernel.checkpoint();
      try {
        const {result, transfers} = preview(kernel, current.parts, manifest);
        self.postMessage({result}, transfers);
      } finally {
        kernel.releaseSince(temp);
      }
    }
  } catch (error) {
    console.error(error);
    const code = error.message.startsWith('CAD_') ? error.message : 'CAD_EXPORT_FAILED';
    self.postMessage({error: code, detail: error.detail});
  }
};

