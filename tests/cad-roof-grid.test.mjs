import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {Matrix4, Vector3} from 'three';
import {createCadRoofPreview} from '../src/cadRoofPreview.mjs';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {readCadRoofGrid} from '../src/cadRoofGrid.mjs';
import {cellToWorld, hasStud, placePiece, worldToCell} from '../src/diy.mjs';
import {cadDefaults, cadPreviewTransform, resizeCadStudCount, withAttachments} from '../src/makerCad.mjs';

test('the stock roof grid picks full studs and reserves the mounted hardware', async () => {
  const folder = new URL('../public/model/', import.meta.url);
  const manifest = JSON.parse(await readFile(new URL('SophiAtom.json', folder), 'utf8'));
  const bytes = await readFile(new URL(manifest.glb, folder));
  const car = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  const top = car.scene.getObjectByName('fusion-16');
  const roof = readCadRoofGrid(top, manifest.parts);
  assert.ok(Math.abs(roof.surfaceY - 37) < .001);
  assert.ok(hasStud(0, 0, roof));
  assert.ok(!hasStud(-2, -4, roof), 'A stud clipped by the front opening is unavailable');
  assert.ok(!hasStud(0, 5, roof), 'A mounting hole is unavailable');
  const rear = cellToWorld(0, 0, roof);
  const front = cellToWorld(0, -1, roof);
  assert.ok(Math.abs(rear.z - front.z - 7.5) < .001);
  assert.deepEqual(worldToCell(front.x, front.z, roof), {col: 0, row: -1});
  assert.ok(roof.keepouts.some(area => area.label === 'Mosaico'));

  const selected = {type: 'brick-1x1', col: 0, row: 4};
  assert.ok(placePiece([], selected, {grid: roof, reserved: roof.keepouts}).ok);
  const mounted = withAttachments(manifest, [{...manifest.spoiler, id: 'spoiler'}]);
  const withAccessory = readCadRoofGrid(top, mounted.parts);
  assert.equal(placePiece([], selected, {grid: withAccessory, reserved: withAccessory.keepouts}).code, 'reserved');
  const withPhone = withAttachments(manifest, [{...manifest.phoneMount, id: 'phoneMount'}]);
  const phoneRoof = readCadRoofGrid(top, withPhone.parts);
  assert.equal(placePiece([], {type: 'brick-1x1', col: 3, row: -2},
    {grid: phoneRoof, reserved: phoneRoof.keepouts}).code, 'reserved');
});

test('live roof preview increases the stud count without scaling the cylinders', async () => {
  const folder = new URL('../public/model/', import.meta.url);
  const manifest = JSON.parse(await readFile(new URL('SophiAtom.json', folder), 'utf8'));
  const bytes = await readFile(new URL(manifest.glb, folder));
  const car = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  const top = car.scene.getObjectByName('fusion-16');
  car.scene.updateMatrixWorld(true);
  const preview = createCadRoofPreview(top, cadDefaults);
  const part = manifest.parts.find(({id}) => id === top.name);
  const stockPosition = top.position.clone();
  const apply = dimensions => {
    const target = resizeCadStudCount(resizeCadStudCount({...cadDefaults, ...dimensions},
      'width_base_1'), 'length_base_1');
    const transform = cadPreviewTransform(part, cadDefaults, target);
    preview.apply(target, transform);
    top.scale.set(...transform.scale);
    top.position.copy(stockPosition).multiply(top.scale).addScaledVector(new Vector3(...transform.offset), .001);
    top.updateMatrixWorld(true);
    return top.children.find(node => node.isInstancedMesh);
  };
  const long = apply({width_base_1: 58, length_base_1: 200});
  const count = long.count;
  assert.ok(count > 100, 'long roof fills with new studs');
  const instance = new Matrix4();
  long.getMatrixAt(0, instance);
  const scale = new Vector3().setFromMatrixScale(instance.premultiply(long.matrixWorld));
  assert.ok(Math.abs(scale.x - 1) < 1e-6 && Math.abs(scale.z - 1) < 1e-6);
  const short = apply({width_base_1: 58, length_base_1: 92});
  assert.ok(short.count > 0 && short.count < count, 'studs disappear when shrinking');
  preview.dispose();
  assert.ok(!top.children.some(node => node.isInstancedMesh));
});
