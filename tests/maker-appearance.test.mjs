import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Mesh, MeshStandardMaterial, BoxGeometry} from 'three';
import {normalizeMakerColors, createMakerPaint} from '../src/makerAppearance.mjs';

const {parts} = JSON.parse(readFileSync(new URL('../public/model/SophiAtom.json', import.meta.url), 'utf8'));

test('color settings round-trip and unsupported input is ignored', () => {
  assert.deepEqual(normalizeMakerColors({top: '#ABCDEF', wheels: 'red', extra: '#ffffff'}),
    {lower: null, middle: null, top: '#abcdef', wheels: null});
  assert.deepEqual(normalizeMakerColors(undefined), {lower: null, middle: null, top: null, wheels: null});
});

test('paint matches both stock and regenerated parts without affecting shared materials', () => {
  const stock = new MeshStandardMaterial({color: '#123456'});
  const geometry = new BoxGeometry();
  const objects = new Map(parts.map(({id}) => [id, {object: new Mesh(geometry, stock)}]));
  for (const manifestParts of [parts, parts.map(part => ({...part, path: part.path + ':2'}))]) {
    const paint = createMakerPaint(manifestParts, objects);
    const colors = normalizeMakerColors({lower: '#448800', top: '#880044', wheels: '#884400'});
    paint.apply(colors);
    for (const [id, expected] of [
      ['fusion-1', '448800'], ['fusion-5', '884400'], ['fusion-7', '884400'],
      ['fusion-13', '884400'], ['fusion-14', '884400'], ['fusion-15', '123456'], ['fusion-16', '880044'],
    ]) {
      assert.equal(objects.get(id).object.material.color.getHexString(), expected, id);
    }
    assert.equal(objects.get('fusion-2').object.material, stock);
    paint.apply(normalizeMakerColors());
    assert.ok([...objects.values()].every(({object}) => object.material === stock));
    paint.dispose();
  }
  geometry.dispose();
  stock.dispose();
});
