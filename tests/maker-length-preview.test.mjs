import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BufferGeometry, Float32BufferAttribute, Group, Mesh, Vector3} from 'three';
import {createLengthPreview, fitLengthHalf} from '../src/makerLengthPreview.mjs';

const part = (component, id) => ({id, path: 'SophiAtom › ' + component});

test('length preview anchors the front and moves the rear without changing the source mesh', () => {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([0, 0, -.045, 0, 0, 0, 0, 0, .049], 3));
  const chassis = new Group();
  chassis.position.z = .020;
  const mesh = new Mesh(geometry);
  chassis.add(mesh);
  chassis.updateMatrixWorld(true);
  const preview = createLengthPreview([
    part('Base_level_1:1', 'chassis'), part('rear_wheel:2', 'rear'),
    part('front_wheel:1', 'front'), part('3D_PCB1', 'board'),
  ], new Map([['chassis', {object: chassis}]]), 94);

  preview.apply(.106);
  assert.notEqual(mesh.geometry, geometry);
  const vertices = mesh.geometry.getAttribute('position');
  const front = mesh.localToWorld(new Vector3().fromBufferAttribute(vertices, 0));
  const back = mesh.localToWorld(new Vector3().fromBufferAttribute(vertices, 2));
  assert.ok(Math.abs(front.z + .025) < 1e-6);
  assert.ok(Math.abs(back.z - .175) < 1e-6);
  assert.ok(Math.abs(geometry.getAttribute('position').getZ(2) - .049) < 1e-6);
  assert.equal(preview.measure(), 200);
  assert.equal(preview.rearOffset('rear'), .106);
  assert.equal(preview.rearOffset('front'), 0);
  assert.equal(preview.rearOffset('board'), 0);

  preview.apply(0);
  assert.equal(mesh.geometry, geometry);
  assert.equal(preview.rearOffset('rear'), 0);
  preview.dispose();
  geometry.dispose();
});

test('a 150 mm right view keeps the original zoom when it still fits', () => {
  const baseline = .076;
  const size = {x:.105, y:.045, z:.156};
  const rightView = [0,0,-1,0, 0,1,0,0, 1,0,0,0, 0,0,0,1];
  assert.equal(fitLengthHalf(baseline,size,rightView,1.4),baseline);
  const narrow = fitLengthHalf(baseline,size,rightView,.7);
  assert.ok(narrow >= size.z / 2 && narrow < .09);
});
