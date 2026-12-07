import {Box3, Matrix3, Sphere, Vector3} from 'three';

const chassis = new Set(['base_level_1', 'middle_base', 'top_plate']);
const rear = new Set(['mini_servo', 'rear_wheel', 'servo_ear']);
const componentName = ({path, name}) => (path ?? name).split('›').at(-1).trim()
  .replace(/:\d+$/, '').toLowerCase();

export function fitLengthHalf(baseline, {x, y, z}, matrix, aspect) {
  const horizontal = (Math.abs(matrix[0]) * x + Math.abs(matrix[1]) * y + Math.abs(matrix[2]) * z) / 2;
  const vertical = (Math.abs(matrix[4]) * x + Math.abs(matrix[5]) * y + Math.abs(matrix[6]) * z) / 2;
  return Math.max(baseline, Math.max(horizontal / aspect, vertical) * Math.min(aspect, 1) / .9);
}

export function createLengthPreview(parts, objects, length) {
  const stockMeshes = [];
  const rearParts = new Set();
  let base;
  for (const part of parts) {
    const name = componentName(part);
    const object = objects.get(part.id)?.object;
    if (name === 'base_level_1') base = object;
    if (chassis.has(name)) object?.traverse(mesh => {
      const stock = mesh.geometry;
      const original = stock?.getAttribute('position');
      if (original && mesh.isMesh) stockMeshes.push({mesh, stock, original, matrix: mesh.matrixWorld.clone()});
    });
    if (rear.has(name)) rearParts.add(part.id);
  }

  // Stretch between the front mounts and the rear servo mounts.
  // The rear limit follows the cut inserted into a regenerated CAD solid.
  const start = .019;
  const end = .030 + (length - 94) / 1000;
  const weightAt = z => Math.max(0, Math.min(1, (z - start) / (end - start)));
  let entries;
  let offset = 0;

  function prepare() {
    const result = [];
    const point = new Vector3();
    for (const {mesh, stock, original, matrix} of stockMeshes) {
      const geometry = stock.clone();
      const direction = new Vector3(0, 0, 1)
        .applyMatrix3(new Matrix3().setFromMatrix4(matrix).invert());
      const weight = new Float32Array(original.count);
      for (let i = 0; i < weight.length; i++) {
        point.fromBufferAttribute(original, i).applyMatrix4(matrix);
        weight[i] = weightAt(point.z);
      }
      if (!stock.boundingBox) stock.computeBoundingBox();
      const bounds = stock.boundingBox;
      geometry.boundingBox = bounds.clone();
      geometry.boundingSphere = new Sphere();
      const parallel = direction.x === 0 && direction.y === 0
        && matrix.elements[2] === 0 && matrix.elements[6] === 0;
      const minWeight = weightAt(bounds.min.z * matrix.elements[10] + matrix.elements[14]);
      const maxWeight = weightAt(bounds.max.z * matrix.elements[10] + matrix.elements[14]);
      result.push({mesh, stock, geometry, original, weight, direction, parallel, minWeight, maxWeight});
    }
    return result;
  }

  function apply(delta) {
    if (offset === delta) return;
    offset = delta;
    entries ??= prepare();
    for (const {mesh, stock, geometry, original, weight, direction, parallel, minWeight, maxWeight} of entries) {
      mesh.geometry = delta ? geometry : stock;
      if (!delta) continue;
      const positions = geometry.getAttribute('position');
      if (parallel && !original.isInterleavedBufferAttribute) {
        const before = original.array;
        const after = positions.array;
        const distance = delta * direction.z;
        for (let i = 0, z = 2; i < weight.length; i++, z += 3) {
          if (weight[i]) after[z] = before[z] + distance * weight[i];
        }
      } else {
        for (let i = 0; i < weight.length; i++) {
          if (weight[i] === 0) continue;
          const distance = delta * weight[i];
          positions.setXYZ(i, original.getX(i) + direction.x * distance,
            original.getY(i) + direction.y * distance, original.getZ(i) + direction.z * distance);
        }
      }
      positions.needsUpdate = true;
      const bounds = geometry.boundingBox.copy(stock.boundingBox);
      if (parallel) {
        bounds.min.z += direction.z * delta * minWeight;
        bounds.max.z += direction.z * delta * maxWeight;
      } else {
        bounds.min.addScaledVector(direction, delta);
        bounds.max.addScaledVector(direction, delta);
        bounds.union(stock.boundingBox);
      }
      bounds.getBoundingSphere(geometry.boundingSphere);
    }
  }

  return {
    apply,
    measure: () => {
      if (!base) return null;
      const bounds = new Box3().setFromObject(base);
      return Math.round((bounds.max.z - bounds.min.z) * 100_000) / 100;
    },
    rearOffset: id => rearParts.has(id) ? offset : 0,
    dispose() {
      apply(0);
      for (const entry of entries ?? []) entry.geometry.dispose();
    },
  };
}
