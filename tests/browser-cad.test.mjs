import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import test from 'node:test';
import {OcctKernel} from 'occt-wasm';
import {buildBrowserAssembly, mountedAttachment, openStockCad} from '../src/browserCadGeometry.mjs';
import {cadAttachments, cadDefaults, withAttachments} from '../src/makerCad.mjs';

test('base preview keeps the fastener seats in the front and rear mounting regions', async () => {
  const {cadMountSpans, mapCadMountPoint} = await import('../src/cadMountPreview.mjs');
  const next = {...cadDefaults, width_base_1: 88.4, length_base_1: 133.7, height_base_1: 22};
  const spans = cadMountSpans('Base_level_1', cadDefaults, next);
  const front = [28, 9.5, -11.487];
  const rear = [-28, 10, 52.513];
  const frontNext = mapCadMountPoint(front.slice(), spans);
  const rearNext = mapCadMountPoint(rear.slice(), spans);
  assert.equal(mapCadMountPoint([29.5, 14, 62], spans)[1], 22, 'the outer wall rises with the chassis');
  const round = values => values.map(value => Number(value.toFixed(3)));
  assert.deepEqual(round(frontNext), [42.2, 9.5, -11.487]);
  assert.deepEqual(round(rearNext), [-42.2, 10, 92.213]);
  assert.deepEqual(round(mapCadMountPoint([17.5, 14, 30], spans)), [31.7, 14, 69.7],
    'the inboard rear screw seat moves with the servo and keeps its height');
  assert.deepEqual(round(mapCadMountPoint(rearNext, cadMountSpans('Base_level_1', next, cadDefaults))), rear);
  const axle = cadMountSpans('Front_axis', cadDefaults, next);
  assert.deepEqual(round(mapCadMountPoint([37, 9.5, -11.487], axle)), [51.2, 9.5, -11.487]);
});

test('browser CAD builds a 150 mm base and keeps round studs on the design grid', async () => {
  const kernel = await OcctKernel.init();
  try {
    const stock = openStockCad(kernel, gunzipSync(await readFile(new URL('../cad/SophiAtom.step.gz', import.meta.url))).toString());
    const stockBase = stock.find(({kind}) => kind === 'Base_level_1');
    const originalBase = kernel.located(stockBase.shape, stockBase.matrix);
    for (const x of [-23, 23]) {
      assert.ok(kernel.containsPoint(originalBase, {x, y: -18, z: 10}, .0001), 'both sides have the raised mounting rib');
      assert.ok(!kernel.containsPoint(originalBase, {x, y: -14, z: 10}, .0001), 'the front of the rib remains open');
    }
    const values = {...cadDefaults, length_base_1: 150};
    const parts = buildBrowserAssembly(kernel, stock, values);
    assert.equal(parts.length, 18);
    assert.ok(parts.some(({name}) => name === 'MOSAICO'));
    assert.ok(parts.every(({name}) => name !== 'Spoiler'));
    const base = parts.find(({kind}) => kind === 'Base_level_1').shape;
    const top = parts.find(({kind}) => kind === 'top_plate').shape;
    for (const shape of [base, top]) {
      const {ymin, ymax} = kernel.getBoundingBox(shape);
      assert.ok(Math.abs(ymax - ymin - 150) < .001);
      assert.ok(kernel.isSolid(shape));
      assert.ok(kernel.isValid(shape));
    }
    for (const x of [-23, 23]) {
      assert.ok(kernel.containsPoint(base, {x, y: -18, z: 10}, .0001), 'the rebuilt base keeps both ribs');
      assert.ok(!kernel.containsPoint(base, {x, y: -14, z: 10}, .0001));
    }

    const centerRow = kernel.getSubShapes(top, 'face').flatMap(face => {
      const data = kernel.getFaceCylinderData(face);
      if (!data || Math.abs(data.radius - 2.4) > .0001) return [];
      const bbox = kernel.getBoundingBox(face);
      return Math.abs(bbox.xmax + bbox.xmin) < .0001 ? [(bbox.ymin + bbox.ymax) / 2] : [];
    }).sort((a, b) => a - b);
    assert.equal(centerRow.length, 10);
    assert.ok(Math.abs(centerRow[1] - centerRow[0] - 8) < .001);
    assert.ok(Math.abs(centerRow[2] - centerRow[1] - 8) < .001);
    for (const [index, {kind, matrix, shift}] of parts.entries()) {
      if (['Front_axis', 'front_wheel', 'front_wheel_bearing_1', 'front_wheel_bearing_2',
        'Mini_servo', 'servo_ear', 'rear_wheel'].includes(kind)) {
        const rear = ['Mini_servo', 'servo_ear', 'rear_wheel'].includes(kind);
        assert.equal(shift[1], rear ? -56 : 0, kind);
        assert.ok(Math.abs(matrix[7] - stock[index].matrix[7] - (rear ? -56 : 0)) < .001, kind);
      }
    }
    const manifestUrl = new URL('../public/model/SophiAtom.json', import.meta.url);
    const manifest = JSON.parse(await readFile(manifestUrl, 'utf8'));
    const attachments = cadAttachments.map(({id}) => ({...manifest[id], id}));
    const mounted = withAttachments({...manifest, values}, attachments);
    assert.equal(mounted.parts.length, 20);
    for (const {id, step, part} of attachments) {
      const bytes = await readFile(new URL(step, manifestUrl));
      const accessory = mountedAttachment(kernel, id, Uint8Array.from(bytes).buffer, values);
      assert.ok(kernel.isSolid(accessory.shape) && kernel.isValid(accessory.shape));
      const bbox = kernel.getBoundingBox(kernel.located(accessory.shape, accessory.matrix));
      const preview = mounted.parts.find(previewPart => previewPart.id === part.id);
      const lengthShift = id === 'phoneMount' ? 28 : 56;
      assert.equal(mounted.cadShifts[part.id][2], lengthShift);
      assert.ok(Math.abs(preview.min[2] + bbox.ymax) < .01);
      assert.ok(Math.abs(preview.max[2] + bbox.ymin) < .01);
      assert.ok(Math.abs(preview.min[1] - bbox.zmin) < .001);
    }
  } finally {
    kernel[Symbol.dispose]();
  }
});

test('fast CAD preview stretches from the front and follows the exact rear assembly offsets', async () => {
  const {cadPreviewTransform} = await import('../src/makerCad.mjs');
  const {cadMountSpans, mapCadMountPoint} = await import('../src/cadMountPreview.mjs');
  const next = {...cadDefaults, width_base_1: 80, length_base_1: 120, height_base_1: 16};
  const base = {path: 'SophiAtom › Base_level_1', min: [-30, 0, -25], max: [30, 14, 69]};
  const adjustments = cadMountSpans('Base_level_1', cadDefaults, next);
  const front = mapCadMountPoint(base.min, adjustments);
  const back = mapCadMountPoint(base.max, adjustments);
  assert.deepEqual(front.map(Math.round), [-40, 0, -25]);
  assert.deepEqual(back.map(Math.round), [40, 16, 95]);
  assert.deepEqual(mapCadMountPoint([30, 14, -25], adjustments).map(Math.round), [40, 16, -25]);
  const servo = {path: 'SophiAtom › Mini_servo:2', min: [-31.2, 4, 31], max: [0, 16, 63]};
  assert.deepEqual(cadPreviewTransform(servo, cadDefaults, next), {scale: [1, 1, 1], offset: [-10, 0, 26]});
  assert.equal(cadPreviewTransform(base, cadDefaults, {...cadDefaults, circle_row: 2}), null);
});

test('precise CAD preserves both rear servo screw seats under simultaneous changes', async () => {
  const kernel = await OcctKernel.init();
  try {
    const stock = openStockCad(kernel, gunzipSync(await readFile(new URL('../cad/SophiAtom.step.gz', import.meta.url))).toString());
    const base = stock.find(({kind}) => kind === 'Base_level_1');
    const original = kernel.located(base.shape, base.matrix);
    const parts = stock.filter(({kind}) => kind === 'Base_level_1' || kind === 'Mini_servo');
    const values = {...cadDefaults, width_base_1: 88.4, length_base_1: 104.7, height_base_1: 22};
    const [built, ...servos] = buildBrowserAssembly(kernel, parts, values);
    const bounds = kernel.getBoundingBox(built.shape);
    assert.ok(Math.abs(bounds.xmax - bounds.xmin - 88.4) < .001);
    assert.ok(Math.abs(bounds.ymax - bounds.ymin - 104.7) < .001);
    assert.ok(Math.abs(bounds.zmax - bounds.zmin - 22) < .001);
    assert.ok(kernel.containsPoint(built.shape, {x: 0, y: -67 - 10.7, z: 21}, .0001), 'the rear exterior wall reaches the new height');
    for (const [index, servo] of servos.entries()) {
      const [dx, dy, dz] = servo.shift;
      assert.ok(Math.abs(dx - Math.sign(parts[index + 1].matrix[3]) * 14.2) < .001);
      assert.ok(Math.abs(dy + 10.7) < .001);
      assert.equal(dz, 0);
      const footprint = [];
      for (const x of [16, 17, 17.5, 18, 19]) {
        for (const y of [-29.5, -30, -30.5, -31, -31.5]) {
          const side = x * Math.sign(dx);
          const before = kernel.containsPoint(original, {x: side, y, z: 13}, .0001);
          footprint.push(before);
          assert.equal(kernel.containsPoint(built.shape, {x: side + dx, y: y + dy, z: 13}, .0001), before);
        }
      }
      assert.ok(footprint.includes(true) && footprint.includes(false), 'samples cover the seat and its opening');
    }
    const [narrow] = buildBrowserAssembly(kernel, parts, {
      ...cadDefaults, width_base_1: 58, length_base_1: 92, height_base_1: 13, corcle_collumn: 4,
    });
    const narrowBounds = kernel.getBoundingBox(narrow.shape);
    assert.ok(Math.abs(narrowBounds.xmax - narrowBounds.xmin - 58) < .001);
    assert.ok(Math.abs(narrowBounds.ymax - narrowBounds.ymin - 92) < .001);
    assert.ok(Math.abs(narrowBounds.zmax - narrowBounds.zmin - 13) < .001);
    for (const x of [-18, -17, 17, 18]) {
      for (const y of [-29.5, -30, -30.5, -31]) {
        assert.equal(kernel.containsPoint(narrow.shape, {x, y: y + 2, z: 12.5}, .0001),
          kernel.containsPoint(original, {x, y, z: 12.5}, .0001), `rear seat at ${x}, ${y}`);
      }
    }
  } finally {
    kernel[Symbol.dispose]();
  }
});
