import {Box3, Vector3} from 'three';
import {STUD_GRID, worldToCell} from './diy.mjs';

const {pitch, studDiameter, studHeight} = STUD_GRID;
const centerGap = 7.5;

function keepout(part, grid, label) {
  const [minX, minY, minZ] = part.min;
  const [maxX, maxY, maxZ] = part.max;
  const level = Math.max(0, minY - grid.surfaceY);
  return {
    label,
    col: (minX - grid.originX) / pitch + .5,
    row: (minZ - grid.originZ) / pitch + .5 - grid.frontRowOffset / pitch,
    cols: (maxX - minX) / pitch,
    rows: (maxZ - minZ + grid.frontRowOffset) / pitch,
    level, height: maxY - grid.surfaceY - level,
  };
}

export function readCadRoofGrid(topPlate, assemblyParts) {
  topPlate.updateWorldMatrix(true, true);
  const bounds = new Box3().setFromObject(topPlate);
  if (bounds.isEmpty()) return null;
  const min = bounds.min.multiplyScalar(1000);
  const max = bounds.max.multiplyScalar(1000);
  const grid = {
    native: true,
    pitch, studDiameter, studHeight,
    surfaceY: max.y - studHeight,
    originX: (min.x + max.x) / 2,
    originZ: (min.z + max.z + centerGap) / 2,
    frontRowOffset: pitch - centerGap,
    studs: new Set(),
    extraStuds: [],
  };
  // Each full stud is a circular cap at the top-plate maximum. Ignore clips beside
  // the front slot and openings for hardware instead of inventing support there.
  const caps = new Map();
  const seen = new Map();
  const sample = new Vector3();
  topPlate.traverse(mesh => {
    const position = mesh.geometry?.getAttribute('position');
    if (!position) return;
    const transform = mesh.matrixWorld.elements.join(',');
    if (!seen.has(position)) seen.set(position, new Set());
    const transforms = seen.get(position);
    if (transforms.has(transform)) return;
    transforms.add(transform);
    for (let i = 0; i < position.count; i++) {
      sample.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld).multiplyScalar(1000);
      if (Math.abs(sample.y - max.y) > .015) continue;
      const {col, row} = worldToCell(sample.x, sample.z, grid);
      const key = row + ':' + col;
      const limits = caps.get(key);
      if (limits) {
        limits[0] = Math.min(limits[0], sample.x);
        limits[1] = Math.max(limits[1], sample.x);
        limits[2] = Math.min(limits[2], sample.z);
        limits[3] = Math.max(limits[3], sample.z);
      } else caps.set(key, [sample.x, sample.x, sample.z, sample.z]);
    }
  });
  for (const [key, [minX, maxX, minZ, maxZ]] of caps) {
    if ([maxX - minX, maxZ - minZ].every(span => Math.abs(span - studDiameter) < .18)) {
      grid.studs.add(key);
    }
  }
  const half = pitch / 2;
  grid.minCol = Math.ceil((min.x + half - grid.originX - .01) / pitch);
  grid.maxCol = Math.floor((max.x - half - grid.originX + .01) / pitch);
  grid.minRow = Math.ceil((min.z + half - grid.originZ - grid.frontRowOffset - .01) / pitch);
  grid.maxRow = Math.floor((max.z - half - grid.originZ + .01) / pitch);
  grid.cols = grid.maxCol - grid.minCol + 1;
  grid.rows = grid.maxRow - grid.minRow + 1;
  return withCadRoofKeepouts(grid, assemblyParts);
}

export function withCadRoofKeepouts(grid, assemblyParts) {
  const keepouts = assemblyParts.flatMap(part => {
    if (part.name === 'Mosaico' || /(?:^|›\s*)MOSAICO(?::\d+)?$/i.test(part.path ?? '')) {
      return [keepout(part, grid, 'Mosaico')];
    }
    return part.group === 'accessories' ? [keepout(part, grid, part.name)] : [];
  });
  return {...grid, keepouts};
}
