// Rebuild the two lightweight preview assets when replacing the master STEP or GLB.
// Run with Node 22+ after npm ci. Original CAD and full assembly export are unchanged.
import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {gzipSync, gunzipSync} from 'node:zlib';
import {OcctKernel} from 'occt-wasm';
import {BufferGeometry, BufferAttribute, Mesh} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import {exportBrowserStep, openStockCad} from '../src/browserCadGeometry.mjs';

const model = new URL('../public/model/', import.meta.url);
const cad = new URL('../cad/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('SophiAtom.json', model)));
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) { this.result = await blob.arrayBuffer(); this.onloadend?.(); }
};

// Fusion emits one primitive per face, with many faces sharing the same large
// attribute buffers. Share the vertex data *once* per part and rebase indices.
function batch(part) {
  const vertices = new Map();
  const indices = [];
  let material;
  let vertexCount = 0;
  part.traverse(node => {
    if (node === part) return;
    node.updateMatrix();
    assert.ok(node.matrix.equals(node.matrix.clone().identity()), 'Unexpected nested transform');
    if (!node.isMesh) return;
    material ??= node.material;
    assert.equal(node.material, material, 'Parts with multiple materials must be batched separately');
    const {index, attributes: {position, normal}} = node.geometry;
    assert.ok(index && normal && position && position.count === normal.count);
    if (!vertices.has(position)) {
      vertices.set(position, {offset: vertexCount, normal});
      vertexCount += position.count;
    }
    const entry = vertices.get(position);
    assert.equal(entry.normal, normal);
    for (const i of index.array) indices.push(i + entry.offset);
  });
  const positions = new Float32Array(3 * vertexCount), normals = new Float32Array(3 * vertexCount);
  for (const [position, {offset, normal}] of vertices) {
    positions.set(position.array, 3 * offset);
    normals.set(normal.array, 3 * offset);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  part.clear().add(new Mesh(geometry, material));
  return indices.length / 3;
}

async function compactGlb() {
  const bytes = await readFile(new URL(manifest.glb, model));
  const {scene} = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
  let triangles = 0;
  for (const {id} of manifest.parts) triangles += batch(scene.getObjectByName(id));
  const glb = await new GLTFExporter().parseAsync(scene, {binary:true});
  const packed = gzipSync(new Uint8Array(glb), {level: 9});
  await writeFile(new URL(manifest.previewGlb, model), packed);
  console.log('Preview GLB:', triangles, 'triangles,', bytes.length, 'to', packed.length, 'bytes');
}

async function compactStep() {
  const kernel = await OcctKernel.init();
  try {
    const bytes = await readFile(new URL(manifest.step + '.gz', cad));
    const stock = openStockCad(kernel, gunzipSync(bytes).toString());
    // The non-parametric PCB is already represented in the GLB. Never omit it
    // from a downloaded assembly; only the interactive meshing worker uses this.
    const movingParts = stock.filter(part => !part.kind.startsWith('3D_PCB'));
    assert.equal(movingParts.length, 17);
    const packed = gzipSync(exportBrowserStep(kernel, movingParts), {level: 9});
    await writeFile(new URL('SophiAtom-preview.step.gz', cad), packed);
    console.log('Preview STEP:', bytes.length, 'to', packed.length, 'bytes');
  } finally {
    kernel[Symbol.dispose]();
  }
}
await compactGlb();
await compactStep();
