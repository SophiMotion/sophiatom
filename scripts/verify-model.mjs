import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {cadAttachments, cadDefaults} from '../src/makerCad.mjs';

const model = new URL('../public/model/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('manifest.json', model), 'utf8'));
assert.equal(manifest.source.name, '舵机小车.f3z');
assert.match(manifest.source.sha256, /^[a-f0-9]{64}$/);
assert.ok(manifest.parts.length >= 5);
const file = await readFile(new URL(manifest.glb, model));
assert.equal(file.toString('ascii', 0, 4), 'glTF');
assert.equal(file.readUInt32LE(4), 2);
assert.equal(file.readUInt32LE(8), file.length);
const document = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)));
const ids = new Set(document.nodes.map(node => node.name));
assert.ok(manifest.parts.every(part => ids.has(part.id)), '装配清单须与网格节点逐项匹配');
assert.equal(new Set(manifest.parts.map(part => part.id)).size, manifest.parts.length);
for (const entry of manifest.wheels ?? []) {
  assert.ok(entry.parts.length && entry.parts.every(id => ids.has(id)), '轮子必须引用真实节点');
  assert.ok(entry.center.length === 3 && entry.center.every(Number.isFinite));
  assert.ok(entry.axis.length === 3 && Math.hypot(...entry.axis) > .01);
}
for (const entry of manifest.adjustments ?? []) {
  assert.ok(entry.parts.length && entry.parts.every(id => ids.has(id)), '结构参数必须引用真实节点');
  assert.ok(entry.min <= entry.default && entry.default <= entry.max);
  if (entry.kind === 'radial') {
    for (const id of entry.parts) {
      const tread = entry.treads[id];
      assert.ok(tread.radius > tread.protectedRadius);
      assert.ok(tread.center.length === 3 && tread.center.every(Number.isFinite));
      assert.ok(Math.abs(Math.hypot(...tread.axis) - 1) < .001);
    }
  } else assert.ok(entry.axis.length === 3 && entry.axis.every(Number.isFinite));
}
console.log(`${manifest.parts.length} CAD groups, ${manifest.wheels?.length ?? 0} wheels, ${manifest.adjustments?.length ?? 0} adjustment controls`);

const native = JSON.parse(await readFile(new URL('SophiAtom.json', model), 'utf8'));
const nativeMesh = await readFile(new URL(native.glb, model));
assert.equal(nativeMesh.toString('ascii', 0, 4), 'glTF');
assert.equal(nativeMesh.readUInt32LE(8), nativeMesh.length);
const nativeScene = JSON.parse(nativeMesh.toString('utf8', 20, 20 + nativeMesh.readUInt32LE(12)));
const nativeIds = new Set(nativeScene.nodes.map(node => node.name));
assert.ok(native.parts.every(part => nativeIds.has(part.id)));
assert.ok(native.wheels.every(wheel => wheel.parts.every(id => nativeIds.has(id))));
assert.equal(native.source.revision, 'V6');
assert.deepEqual(native.values, cadDefaults);
assert.equal(native.parts.length, 18);
assert.ok(native.parts.some(part => part.name === 'Mosaico'));
const frontWheels = native.parts.filter(part => part.path.endsWith(' › front_wheel'));
assert.equal(frontWheels.length, 2);
for (const {min, max} of frontWheels) {
  assert.ok(Math.abs(max[0] - min[0] - cadDefaults.thickness_wheel) < .01);
  assert.ok(Math.abs(Math.min(Math.abs(min[0]), Math.abs(max[0])) - 32.5) < .01);
}
for (const {id} of cadAttachments) {
  const accessory = native[id];
  assert.ok(!nativeIds.has(accessory.part.id));
  const mesh = await readFile(new URL(accessory.glb, model));
  assert.equal(mesh.toString('ascii', 0, 4), 'glTF');
  const scene = JSON.parse(mesh.toString('utf8', 20, 20 + mesh.readUInt32LE(12)));
  assert.ok(scene.nodes.some(node => node.name === accessory.part.id));
  const step = await readFile(new URL(accessory.step, model));
  assert.equal(createHash('sha256').update(step).digest('hex'), accessory.sha256);
}
const nativeStep = gunzipSync(await readFile(new URL('../cad/' + native.step + '.gz', import.meta.url)));
assert.equal(createHash('sha256').update(nativeStep).digest('hex'), native.source.sha256);
console.log(`${native.source.name} ${native.source.revision} verified with ${native.parts.length} CAD parts and ${cadAttachments.length} optional attachments`);
