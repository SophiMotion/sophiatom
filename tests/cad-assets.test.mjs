import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {cadTemplate} from '../src/cadMeshCache.mjs';
import {readCadRoofGrid} from '../src/cadRoofGrid.mjs';

const models = new URL('../public/model/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('SophiAtom.json', models)));
const original = await readFile(new URL(manifest.glb, models));
const packed = await readFile(new URL(manifest.previewGlb, models));
const parse = async bytes => {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return (await new GLTFLoader().parseAsync(buffer, '')).scene;
};

test('batching preserves every indexed triangle, material, pivot and roof grid', async () => {
  assert.ok(packed.length < original.length / 2);
  const source = await parse(original);
  const compact = await parse(gunzipSync(packed));
  for (const {id} of manifest.parts) {
    const before = source.getObjectByName(id);
    const after = compact.getObjectByName(id);
    assert.ok(before.matrix.equals(after.matrix), id);
    assert.equal(after.children.length, 1);
    const [merged] = after.children;
    const {index, attributes} = merged.geometry;
    let cursor = 0;
    before.traverse(node => {
      if (!node.isMesh) return;
      const geometry = node.geometry;
      assert.equal(node.material.color.getHex(), merged.material.color.getHex(), id);
      for (const vertex of geometry.index.array) {
        const target = index.array[cursor++];
        for (let i = 0; i < 3; i++) {
          if (geometry.attributes.position.array[3 * vertex + i] !== attributes.position.array[3 * target + i]) {
            assert.fail('Changed triangle in ' + id);
          }
        }
      }
    });
    assert.equal(cursor, index.count, id);
  }
  const grid = scene => readCadRoofGrid(scene.getObjectByName('fusion-16'), manifest.parts);
  assert.deepEqual(grid(compact), grid(source));
});

test('CAD templates coalesce concurrent downloads and isolate instance edits', async t => {
  const fetcher = t.mock.method(globalThis, 'fetch', async url => {
    assert.ok(url.includes(manifest.previewGlb));
    return new Response(packed);
  });
  const [a, b] = await Promise.all([cadTemplate(manifest), cadTemplate(manifest)]);
  assert.equal(a, b);
  const instance = a.clone(true);
  instance.getObjectByName('fusion-5').visible = false;
  assert.ok((await cadTemplate(manifest)).getObjectByName('fusion-5').visible);
  assert.equal(fetcher.mock.callCount(), 1);
});
