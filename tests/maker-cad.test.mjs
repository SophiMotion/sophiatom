import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cadDefaults, cadParameters, restoreCadValues, validateCadValues} from '../src/makerCad.mjs';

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

test('base length and width allow 200 mm, including together', () => {
  for (const axis of ['width_base_1', 'length_base_1']) {
    assert.equal(cadParameters.find(({name}) => name === axis).max, 200);
    assert.equal(validateCadValues({...cadDefaults, [axis]: 200})[axis], 200);
    assert.throws(() => validateCadValues({...cadDefaults, [axis]: 200.001}), RangeError);
  }
  const square = {...cadDefaults, length_base_1: 200, width_base_1: 200};
  assert.deepEqual(validateCadValues(square), square);
  assert.deepEqual(restoreCadValues(square), square);
});
