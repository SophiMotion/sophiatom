import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Mesh, MeshStandardMaterial, BoxGeometry} from 'three';
import {normalizeMakerColors, createMakerPaint} from '../src/makerAppearance.mjs';

const {parts, spoiler, phoneMount} = JSON.parse(readFileSync(new URL('../public/model/SophiAtom.json', import.meta.url), 'utf8'));

test('color settings round-trip and unsupported input is ignored', () => {
  assert.deepEqual(normalizeMakerColors({top: '#ABCDEF', wheels: 'red', extra: '#ffffff', phoneMount: '#621CD2'}),
    {lower: null, middle: null, top: '#abcdef', wheels: null, spoiler: null, phoneMount: '#621cd2'});
  assert.deepEqual(normalizeMakerColors(undefined),
    {lower: null, middle: null, top: null, wheels: null, spoiler: null, phoneMount: null});
});

test('paint matches both stock and regenerated parts without affecting shared materials', () => {
  const stock = new MeshStandardMaterial({color: '#123456'});
  const geometry = new BoxGeometry();
  const assembly = [...parts, spoiler.part, phoneMount.part];
  const objects = new Map(assembly.map(({id}) => [id, {object: new Mesh(geometry, stock)}]));
  for (const manifestParts of [assembly, assembly.map(part => ({...part, path: part.path + ':2'}))]) {
    const paint = createMakerPaint(manifestParts, objects);
    const colors = normalizeMakerColors({
      lower: '#448800', top: '#880044', wheels: '#884400', spoiler: '#dd0000', phoneMount: '#2200bb',
    });
    paint.apply(colors);
    for (const [id, expected] of [
      ['fusion-1', '448800'], ['fusion-5', '884400'], ['fusion-7', '884400'],
      ['fusion-13', '884400'], ['fusion-14', '884400'], ['fusion-15', '123456'], ['fusion-16', '880044'],
      [spoiler.part.id, 'dd0000'], [phoneMount.part.id, '2200bb'],
    ]) {
      assert.equal(objects.get(id).object.material.color.getHexString(), expected, id);
    }
    assert.equal(objects.get('fusion-2').object.material, stock);
    paint.apply({...colors, phoneMount: null});
    assert.equal(objects.get(phoneMount.part.id).object.material, stock);
    assert.equal(objects.get(spoiler.part.id).object.material.color.getHexString(), 'dd0000');
    paint.apply(normalizeMakerColors());
    assert.equal(objects.get('fusion-1').object.material.color.getHexString(), '0001ff');
    assert.equal(objects.get('fusion-16').object.material.color.getHexString(), '0001ff');
    paint.dispose();
    assert.ok([...objects.values()].every(({object}) => object.material === stock));
  }
  geometry.dispose();
  stock.dispose();
});
