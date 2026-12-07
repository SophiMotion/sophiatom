import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import test from 'node:test';
import {OcctKernel} from 'occt-wasm';
import {buildBrowserAssembly, openStockCad} from '../src/browserCadGeometry.mjs';
import {cadDefaults} from '../src/makerCad.mjs';

test('browser CAD builds a 150 mm base and keeps round studs on the design grid', async () => {
  const kernel = await OcctKernel.init();
  try {
    const stock = openStockCad(kernel, gunzipSync(await readFile(new URL('../cad/SophiAtom.step.gz', import.meta.url))).toString());
    const parts = buildBrowserAssembly(kernel, stock, {...cadDefaults, length_base_1: 150});
    assert.equal(parts.length, 17);
    const base = parts.find(({kind}) => kind === 'Base_level_1').shape;
    const top = parts.find(({kind}) => kind === 'top_plate').shape;
    for (const shape of [base, top]) {
      const {ymin, ymax} = kernel.getBoundingBox(shape);
      assert.ok(Math.abs(ymax - ymin - 150) < .001);
      assert.ok(kernel.isSolid(shape));
      assert.ok(kernel.isValid(shape));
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
    assert.ok(parts.filter(({kind}) => kind === 'rear_wheel').every(({shift}) => shift[1] === -56));
  } finally {
    kernel[Symbol.dispose]();
  }
});
