import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assemblySteps, assemblyStepsWithSpoiler, assemblyTimeline, assemblyFrame} from '../src/assemblyGuide.mjs';

const {parts, spoiler} = JSON.parse(readFileSync(new URL('../public/model/SophiAtom.json', import.meta.url)));
const distribution = [1, 1, 2, 4, 6, 1, 1, 1, 1];

test('the assembly stages cover every native CAD component, including regenerated names', () => {
  for (const model of [parts, parts.map(part => ({...part, path: part.path + ':1'}))]) {
    const timeline = assemblyTimeline(model);
    assert.equal(timeline.length, model.length);
    assert.deepEqual(assemblySteps.map((_, index) => timeline.filter(part => part.step === index).length), distribution);
  }
});

test('installed pieces stay seated and future pieces stay hidden', () => {
  const timeline = assemblyTimeline(parts);
  const start = assemblyFrame(timeline, 3.25);
  assert.deepEqual(start.get('fusion-1'), [0, 0, 0]);
  assert.equal(start.has('fusion-16'), false);
  assert.ok(start.get('fusion-6')[0] > 0 && start.get('fusion-8')[0] < 0);
  const end = assemblyFrame(timeline, assemblySteps.length);
  assert.equal(end.size, parts.length);
  assert.ok([...end.values()].every(offset => offset.every(value => value === 0)));
});

test('Mosaico is seated before the optional spoiler step', () => {
  const timeline = assemblyTimeline([...parts, spoiler.part]);
  const mosaico = parts.find(part => part.name === 'Mosaico');
  const start = assemblyFrame(timeline, assemblySteps.length - .5);
  assert.ok(start.get(mosaico.id)[1] > 0);
  assert.ok(!start.has(spoiler.part.id));
  const end = assemblyFrame(timeline, assemblyStepsWithSpoiler.length);
  assert.deepEqual(end.get(mosaico.id), [0, 0, 0]);
  assert.deepEqual(end.get(spoiler.part.id), [0, 0, 0]);
});

