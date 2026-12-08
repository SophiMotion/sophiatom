import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {readCadRoofGrid} from '../src/cadRoofGrid.mjs';
import {cellToWorld, hasStud, placePiece, worldToCell} from '../src/diy.mjs';
import {withAttachments} from '../src/makerCad.mjs';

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
