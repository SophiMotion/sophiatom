import {Vector3} from 'three';
import {cadDefaults, cadDimensionSeams, cadRearWall} from './makerCad.mjs';

const mountParts = new Set(['Base_level_1', 'middle_base', 'Front_axis']);
const halfBlend = 2;

export function cadMountSpans(kind, from, to) {
  if (!mountParts.has(kind)) return [];
  const {chassisWidth, axleWidth, chassisLength, baseHeight, rearMountStart, rearMountWidth, rearTrimWidth} = cadDimensionSeams;
  const currentLength = from.length_base_1 - cadDefaults.length_base_1;
  const nextLength = to.length_base_1 - cadDefaults.length_base_1;
  const rearBoundary = rearMountStart + Math.max(0, currentLength);
  const spans = [];
  function add(axis, side, cut, current, next, rear, blend = halfBlend, outerWall) {
    if (next !== current) spans.push({
      axis, side, delta: next - current, rear, rearBoundary, outerWall,
      start: cut - blend, end: cut + blend + current,
    });
  }
  function addWidth(cut, current, next, rear) {
    add(0, 1, cut, current, next, rear);
    add(0, -1, cut, current, next, rear);
  }
  const width = kind === 'Front_axis' ? axleWidth : chassisWidth;
  const previousWidth = (from.width_base_1 - cadDefaults.width_base_1) / 2;
  const nextWidth = (to.width_base_1 - cadDefaults.width_base_1) / 2;
  if (kind === 'Base_level_1') {
    addWidth(chassisWidth, previousWidth, nextWidth, false);
    const trimRear = () => addWidth(rearTrimWidth, Math.min(0, previousWidth), Math.min(0, nextWidth), true);
    if (previousWidth < 0) trimRear();
    addWidth(rearMountWidth, Math.max(0, previousWidth), Math.max(0, nextWidth), true);
    if (previousWidth >= 0) trimRear();
    add(1, 1, baseHeight, from.height_base_1 - cadDefaults.height_base_1, to.height_base_1 - cadDefaults.height_base_1, false, 1);
    add(1, 1, baseHeight, from.height_base_1 - cadDefaults.height_base_1, to.height_base_1 - cadDefaults.height_base_1, true, 1, {
      side: from.width_base_1 / 2 - cadRearWall.width,
      end: cadRearWall.stockEnd + currentLength - cadRearWall.width,
    });
    // A low base trims the top of the rear wall without moving the servo floor.
    if (to.height_base_1 < Math.min(from.height_base_1, cadDefaults.height_base_1)) {
      spans.push({axis: 1, rear: true, rearBoundary, ceiling: to.height_base_1});
    }
    add(2, 1, rearMountStart, currentLength, nextLength);
  } else {
    addWidth(width, previousWidth, nextWidth);
    if (kind !== 'Front_axis') add(2, 1, chassisLength, currentLength, nextLength);
  }
  return spans;
}

export function mapCadMountPoint(point, spans) {
  const x = Math.abs(point[0]);
  const z = point[2];
  for (const {axis, side, start, end, delta, rear, rearBoundary, ceiling, outerWall} of spans) {
    if (rear !== undefined && rear !== (z >= rearBoundary)) continue;
    if (outerWall && x < outerWall.side && z < outerWall.end) continue;
    if (ceiling !== undefined) {
      point[axis] = Math.min(point[axis], ceiling);
      continue;
    }
    const weight = Math.max(0, Math.min(1, (point[axis] * side - start) / (end - start)));
    point[axis] += weight * side * delta;
  }
  return point;
}

export function createCadMountPreview(parts, values) {
  const entries = [];
  for (const [kind, object] of parts) {
    object.traverse(node => {
      if (node.isMesh && node.geometry.hasAttribute('position')) {
        entries.push({kind, node, stock: node.geometry, world: node.matrixWorld.clone()});
      }
    });
  }
  let lastValues = null;
  const sample = new Vector3();
  const point = [0, 0, 0];

  function apply(next) {
    if (next === lastValues) return;
    lastValues = next;
    const spans = new Map(parts.map(([kind]) => [kind, next ? cadMountSpans(kind, values, next) : []]));
    for (const entry of entries) {
      const {node, stock, world, kind} = entry;
      const adjustments = spans.get(kind);
      if (!adjustments.length) {
        node.geometry = stock;
        continue;
      }
      entry.mesh ??= stock.clone();
      entry.inverse ??= world.clone().invert();
      const input = stock.getAttribute('position');
      const output = entry.mesh.getAttribute('position');
      for (let i = 0; i < input.count; i++) {
        sample.fromBufferAttribute(input, i).applyMatrix4(world).multiplyScalar(1000).toArray(point);
        mapCadMountPoint(point, adjustments);
        sample.fromArray(point).multiplyScalar(.001).applyMatrix4(entry.inverse);
        output.setXYZ(i, sample.x, sample.y, sample.z);
      }
      output.needsUpdate = true;
      entry.mesh.computeBoundingBox();
      entry.mesh.computeBoundingSphere();
      node.geometry = entry.mesh;
    }
  }

  function dispose() {
    apply(null);
    for (const {mesh} of entries) mesh?.dispose();
  }

  return {apply, dispose};
}
