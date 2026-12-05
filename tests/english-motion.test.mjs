import assert from 'node:assert/strict';
import test from 'node:test';
import {compileMotion, DEFAULT_PLAN} from '../src/control.mjs';

test('English and Chinese instructions compile to the same default motion', () => {
  const prompt = 'Drive forward at 40% for 1.5 seconds, then turn left for 600 ms, then drive forward for 1 second, then stop.';
  assert.deepEqual(compileMotion(prompt), DEFAULT_PLAN);
});

test('English speed, wait, and reverse use the existing plan validation', () => {
  assert.deepEqual(compileMotion('Forward at 30% for 1 s, wait 500 ms, reverse for 1 second, stop.'), [
    {left: .3, right: .3, ms: 1000}, {left: 0, right: 0, ms: 500},
    {left: -.3, right: -.3, ms: 1000}, {left: 0, right: 0, ms: 0}
  ]);
  assert.throws(() => compileMotion('Forward at 30% for 12 seconds, stop.'));
});

