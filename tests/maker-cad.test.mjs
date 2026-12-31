import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry, Group, Mesh, Raycaster, Vector3} from 'three';
import {buildCadWheelPreviewGeometry, createCadWheelPreview} from '../src/cadWheelPreview.mjs';
import {cadDefaults, cadParameters, cadStudCenters, cadWheelDesign, hasCadPreviewChange, resizeCadStudCount, restoreCadValues, validateCadValues} from '../src/makerCad.mjs';

test('inner diameter and wheel array count trigger immediate preview independently', () => {
  assert.ok(hasCadPreviewChange(cadDefaults, {...cadDefaults, inner_diameter: 25}));
  assert.ok(hasCadPreviewChange(cadDefaults, {...cadDefaults, wheel_patttern_circle: 12}));
});

test('a dense 16-hole array accepts the requested inner diameter and keeps a web between bores', () => {
  const values = validateCadValues({...cadDefaults, outer_diameter: 45.5, inner_diameter: 22.6, wheel_patttern_circle: 16});
  const {radius, inside, holes, holeRadius} = cadWheelDesign(values);
  assert.equal(radius, 22.75);
  assert.equal(inside, 11.3);
  assert.equal(holes.length, 16);
  assert.ok(Math.hypot(holes[1][0] - holes[0][0], holes[1][1] - holes[0][1]) - 2 * holeRadius >= .249);
});

test('wheel preview exposes the requested bore count without changing the outer diameter', () => {
  for (const [inside, count] of [[23, 10], [27.1, 14]]) {
    const values = {...cadDefaults, outer_diameter: 45.5, inner_diameter: inside, wheel_patttern_circle: count};
    const {holes, spacing} = cadWheelDesign(values);
    const geometry = buildCadWheelPreviewGeometry(values);
    geometry.computeBoundingBox();
    assert.ok(Math.abs((geometry.boundingBox.max.x - geometry.boundingBox.min.x) * 1000 - 45.5) < .001);
    assert.equal(holes.length, count);
    const mesh = new Mesh(geometry);
    const ray = new Raycaster();
    const hit = (x, y) => {
      ray.set(new Vector3(x / 1000, .05, -y / 1000), new Vector3(0, -1, 0));
      return ray.intersectObject(mesh).length;
    };
    for (const [x, y] of holes) assert.equal(hit(x, y), 0, 'each bore is open');
    assert.ok(hit(Math.hypot(...holes[0]) * Math.cos(spacing), Math.hypot(...holes[0]) * Math.sin(spacing)));
    mesh.material.dispose();
    geometry.dispose();
  }
});

test('the wheel viewer keeps the original mesh until parameters change and restores it afterward', () => {
  const object = new Group();
  const stock = new Mesh(new BoxGeometry());
  object.add(stock);
  const preview = createCadWheelPreview(
    new Map([['wheel', {side: 'right', center: new Vector3()}]]),
    new Map([['wheel', {object, position: new Vector3()}]]),
    {values: cadDefaults, parts: [{id: 'wheel', path: 'SophiAtom › front_wheel', min: [32, -16, -16], max: [46, 16, 16]}]},
  );
  preview.apply(cadDefaults);
  assert.equal(object.children[0], stock);
  preview.apply({...cadDefaults, inner_diameter: 25});
  assert.equal(object.children.length, 1);
  assert.notEqual(object.children[0], stock);
  preview.dispose();
  assert.equal(object.children[0], stock);
  stock.geometry.dispose();
  stock.material.dispose();
});

test('changing base dimensions adds rows and columns at the original stud pitch', () => {
  const wide = resizeCadStudCount({...cadDefaults, width_base_1: 92}, 'width_base_1');
  const large = resizeCadStudCount({...wide, length_base_1: 200}, 'length_base_1');
  assert.equal(large.circle_row, 5);
  assert.equal(large.corcle_collumn, 11);
  const centers = cadStudCenters(validateCadValues(large));
  assert.equal(centers.length, 11 * 22);
  assert.equal(centers[1][1] - centers[0][1], 8);
  assert.equal(centers[22][0] - centers[0][0], 8);
  const small = resizeCadStudCount({...large, length_base_1: 92}, 'length_base_1');
  assert.equal(small.corcle_collumn, 4);
  assert.equal(resizeCadStudCount({...small, length_base_1: 94}, 'length_base_1').corcle_collumn, 5);
});

test('the model exposes nine editable parameters', () => {
  assert.equal(cadParameters.length, 9);
  assert.equal(cadDefaults.width_base_1, 60);
  assert.equal(cadDefaults.length_base_1, 94);
  assert.equal(cadDefaults.wheel_patttern_circle, 10);
  assert.equal(cadDefaults.corcle_collumn, 5);
  const changed = validateCadValues({...cadDefaults, width_base_1: 70.5, outer_diameter: 34, circle_row: 4});
  assert.equal(changed.width_base_1, 70.5);
  assert.equal(cadParameters.some(({name}) => name === 'length_front_axis'), false);
  assert.equal(changed.outer_diameter, 34);
});

test('only the editable, finite numeric CAD parameters are accepted', () => {
  for (const change of [{length_front_axis: 50}, {width_base_1: "60"}, {height_base_1: Infinity},
    {wheel_patttern_circle: 3.5}, {inner_diameter: 33}, {radius_base: 30}, {arbitrary: 1}]) {
    assert.throws(() => validateCadValues({...cadDefaults, ...change}), RangeError);
  }
  assert.throws(() => validateCadValues({width_base_1: 60}), RangeError);
});

test("saved projects with legacy axle and radius values keep their editable dimensions", () => {
  const saved = {...cadDefaults, width_base_1: 64, radius_base: 6, length_front_axis: 53};
  assert.deepEqual(restoreCadValues(saved), {...cadDefaults, width_base_1: 64});
});

test('all nine maximums triple without relaxing wheel wall or stud grid constraints', () => {
  const largest = {width_base_1:600, length_base_1:600, height_base_1:66,
    outer_diameter:144, thickness_wheel:84, inner_diameter:111,
    wheel_patttern_circle:72, circle_row:36, corcle_collumn:33};
  assert.deepEqual(validateCadValues(largest), largest);
  assert.deepEqual(restoreCadValues(largest), largest);
  for (const {name, max, min, unit} of cadParameters) {
    assert.equal(max, largest[name]);
    assert.throws(() => validateCadValues({...largest, [name]: max + (unit ? .001 : 1)}), RangeError);
    assert.throws(() => validateCadValues({...cadDefaults, [name]: min - 1}), RangeError);
  }
  assert.equal(cadStudCenters(largest).length, 4818);
  assert.throws(() => validateCadValues({...largest, width_base_1: 570}), /CAD_STUD_SPACE/);
  assert.throws(() => validateCadValues({...largest, outer_diameter: 114}), /CAD_WHEEL_WALL/);
});
