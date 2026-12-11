import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assemblySteps, assemblyStepsFor, assemblyTimeline, assemblyFrame} from '../src/assemblyGuide.mjs';
import {normalizeAppearance} from '../src/project.mjs';

const {parts, spoiler, phoneMount} = JSON.parse(readFileSync(new URL('../public/model/SophiAtom.json', import.meta.url)));
const distribution = [1, 1, 2, 4, 6, 1, 1, 1, 1];

test('an animation frame older than the click cannot move playback before the first step', async () => {
  const {assemblyPlaybackPosition} = await import('../src/assemblyGuide.mjs');
  assert.equal(assemblyPlaybackPosition(0, 9, -16, 1700), 0);
  assert.equal(assemblyPlaybackPosition(2, 9, -16, 1700), 2);
  assert.equal(assemblyPlaybackPosition(2, 9, 1700, 1700), 3);
  assert.equal(assemblyPlaybackPosition(2, 9, 20000, 1700), 9);
});

test('saved projects restore the two attachments independently', () => {
  const legacy = normalizeAppearance({spoiler: true});
  assert.equal(legacy.spoiler, true);
  assert.equal(legacy.phoneMount, false);
  const phoneOnly = normalizeAppearance({phoneMount: true});
  assert.equal(phoneOnly.spoiler, false);
  assert.equal(phoneOnly.phoneMount, true);
});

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
  const model = [...parts, spoiler.part];
  const timeline = assemblyTimeline(model);
  const mosaico = parts.find(part => part.name === 'Mosaico');
  const start = assemblyFrame(timeline, assemblySteps.length - .5);
  assert.ok(start.get(mosaico.id)[1] > 0);
  assert.ok(!start.has(spoiler.part.id));
  const end = assemblyFrame(timeline, assemblyStepsFor(model).length);
  assert.deepEqual(end.get(mosaico.id), [0, 0, 0]);
  assert.deepEqual(end.get(spoiler.part.id), [0, 0, 0]);
});

test('the phone mount adds its own step with or without the spoiler', () => {
  for (const others of [[], [spoiler.part]]) {
    const model = [...parts, ...others, phoneMount.part];
    const steps = assemblyStepsFor(model);
    const timeline = assemblyTimeline(model);
    const start = assemblyFrame(timeline, steps.length - 1);
    assert.equal(steps.at(-1).title, '安装手机支架');
    assert.equal(steps.length, assemblySteps.length + others.length + 1);
    assert.ok(start.get(phoneMount.part.id)[1] > 0);
    assert.deepEqual(assemblyFrame(timeline, steps.length).get(phoneMount.part.id), [0, 0, 0]);
  }
});

