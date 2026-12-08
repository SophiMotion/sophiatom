import {BooleanOp} from 'occt-wasm';
import {attachmentShift, cadAttachments, cadDefaults, cadModelName, validateCadValues} from './makerCad.mjs';

const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const zero = {x: 0, y: 0, z: 0};
const limit = 350;
const tolerance = 1e-6;
const deckSurface = 37;
const chassis = new Set(['Base_level_1', 'middle_base', 'top_plate']);
const frontParts = new Set(['front_wheel_bearing_1', 'front_wheel_bearing_2', 'front_wheel']);
const rearParts = new Set(['Mini_servo', 'servo_ear', 'rear_wheel']);

export function openStockCad(kernel, step) {
  const doc = kernel.importXCAFFromSTEP(step);
  try {
    const [root] = doc.getRoots();
    const parts = doc.getChildren(root).map(label => {
      const prototype = doc.getReferredLabel(label) ?? label;
      const {name, shapeHandle: shape, hasColor, color} = doc.getLabelInfo(prototype);
      const matrix = doc.getLocation(label);
      const kind = name.replace(/:\d+$/, '');
      return {name, kind, shape, matrix, color: hasColor ? color : undefined};
    });
    if (parts.length !== 18 || !parts.some(part => part.kind === 'MOSAICO')) throw new Error('CAD_EXPORT_FAILED');
    return parts;
  } finally {
    doc.close();
  }
}

function solid(kernel, shape, name) {
  const bodies = kernel.isSolid(shape) ? [shape] : kernel.getSubShapes(shape, 'solid');
  if (bodies.length !== 1 || !kernel.isValid(bodies[0])) {
    throw Object.assign(new Error('CAD_SHAPE_INVALID'), {detail: name});
  }
  return bodies[0];
}

function region(kernel, axis, low, high) {
  const start = [-limit, -limit, -limit];
  const end = [limit, limit, limit];
  start[axis] = low;
  end[axis] = high;
  return kernel.makeBoxFromCorners({x: start[0], y: start[1], z: start[2]}, {x: end[0], y: end[1], z: end[2]});
}

function fuse(kernel, base, tools) {
  return kernel.unifySameDomain(kernel.booleanOp(BooleanOp.Fuse, [base], tools, {fuzzyValue: tolerance}).result);
}

function stretch(kernel, shape, axis, at, delta, keepHigh = false) {
  if (Math.abs(delta) < tolerance) return shape;
  const direction = axes[axis];
  const low = at + (keepHigh ? Math.min(delta, 0) : 0);
  const high = at - (keepHigh ? 0 : Math.min(delta, 0));
  const left = kernel.intersect(shape, region(kernel, axis, -limit, low));
  const right = kernel.intersect(shape, region(kernel, axis, high, limit));
  const offset = direction.map(n => n * (keepHigh ? -delta : delta));
  const fixed = keepHigh ? right : left;
  const tools = [kernel.translate(keepHigh ? left : right, ...offset)];
  if (delta > 0) {
    // Common with a planar face retains the exact profile, including any interior wires.
    let plane = kernel.makeRectangle(2 * limit, 2 * limit);
    const box = kernel.getBoundingBox(plane);
    plane = kernel.translate(plane, -(box.xmin + box.xmax) / 2, -(box.ymin + box.ymax) / 2, 0);
    if (axis === 0) plane = kernel.rotate(plane, {point: zero, direction: {x: 0, y: 1, z: 0}}, Math.PI / 2);
    if (axis === 1) plane = kernel.rotate(plane, {point: zero, direction: {x: 1, y: 0, z: 0}}, Math.PI / 2);
    plane = kernel.translate(plane, ...direction.map(n => n * at));
    const profile = kernel.intersect(shape, plane);
    for (const face of kernel.getSubShapes(profile, 'face')) {
      tools.push(kernel.extrude(face, ...offset));
    }
  }
  return fuse(kernel, fixed, tools);
}

function cylinder(kernel, radius, height, z, x = 0, y = 0) {
  return kernel.translate(kernel.makeCylinder(radius, height), x, y, z);
}

function upperPlate(kernel, plate, values, lengthDelta) {
  const center = -21.512655575311 - lengthDelta / 2;
  const rows = values.circle_row;
  const columns = values.corcle_collumn;
  const offsets = Array.from({length: 2 * columns}, (_, i) =>
    i <= columns ? -(3.75 + 8 * i) : 3.75 + 8 * (i - columns - 1));
  const studs = [];
  for (let row = -rows; row <= rows; row++) {
    const x = row * 8;
    for (const offset of offsets) {
      const y = center + offset;
      const probes = [{x, y, z: deckSurface - .05}];
      for (let i = 0; i < 8; i++) {
        const angle = i * Math.PI / 4;
        probes.push({x: x + 2.55 * Math.cos(angle), y: y + 2.55 * Math.sin(angle), z: deckSurface - .05});
      }
      if (probes.every(point => kernel.containsPoint(plate, point, tolerance))) {
        studs.push(cylinder(kernel, 2.4, 1.83, deckSurface - .03, x, y));
      }
    }
  }
  if (!studs.length) throw new Error('CAD_STUD_SPACE');
  return fuse(kernel, plate, studs);
}

function chassisPart(kernel, part, values, dx, dl, dz) {
  const {kind, matrix, name} = part;
  let shape = kernel.located(part.shape, matrix);
  const newPattern = kind === 'top_plate' && (dx || dl ||
    values.circle_row !== cadDefaults.circle_row || values.corcle_collumn !== cadDefaults.corcle_collumn);
  if (newPattern) shape = kernel.intersect(shape, region(kernel, 2, -limit, deckSurface));
  if (dx || dl) {
    shape = stretch(kernel, shape, 0, 25.15, dx);
    shape = stretch(kernel, shape, 0, -25.15, dx, true);
    shape = stretch(kernel, shape, 1, -27, dl, true);
  }
  if (kind === 'Base_level_1' && dz) shape = stretch(kernel, shape, 2, 12.25, dz);
  if (newPattern) shape = upperPlate(kernel, solid(kernel, shape, name), values, dl);
  if (kind !== 'Base_level_1' && dz) shape = kernel.translate(shape, 0, 0, dz);
  return solid(kernel, shape, name);
}

function wheelPart(kernel, input, front, values) {
  const outside = values.outer_diameter / 2;
  const inside = values.inner_diameter / 2;
  const height = values.thickness_wheel;
  const count = values.wheel_patttern_circle;
  const shoulder = 1.5;
  const rimStart = height - 4;
  const blank = kernel.makeCylinder(outside, height);
  const edges = kernel.getSubShapes(blank, 'edge').filter(edge => kernel.curveType(edge) === 'circle');
  let tire = kernel.fillet(blank, edges, shoulder);
  const bowl = kernel.translate(kernel.makeCone(6.75, inside, rimStart - 2), 0, 0, 2);
  tire = kernel.cutAll(tire, [bowl, cylinder(kernel, inside, 4.1, rimStart)]);
  const socket = kernel.intersect(input, cylinder(kernel, 6.2, 6, 0));
  const mount = front ? socket : fuse(kernel, socket, [kernel.intersect(input, region(kernel, 2, -4, 0))]);
  tire = fuse(kernel, kernel.cut(tire, cylinder(kernel, 6.18, 6.01, -.01)), [mount]);
  const tools = [];
  const spacing = 2 * Math.PI / count;
  const holeRadius = inside - 2.375;
  const grooveRadius = outside + 2 - Math.min(1, outside * .06);
  const grooveSpacing = Math.min(spacing * .21, 1.59 / outside);
  const phase = front ? Math.PI : Math.PI / 2;
  for (let i = 0; i < count; i++) {
    const hole = (i + .5) * spacing;
    tools.push(cylinder(kernel, 1.975, height, front ? -.02 : 2, holeRadius * Math.cos(hole), holeRadius * Math.sin(hole)));
    for (const offset of [-grooveSpacing, grooveSpacing]) {
      const angle = i * spacing + phase + offset;
      tools.push(cylinder(kernel, 2, height - 2 * shoulder, shoulder,
        grooveRadius * Math.cos(angle), grooveRadius * Math.sin(angle)));
    }
  }
  return kernel.unifySameDomain(kernel.booleanOp(BooleanOp.Cut, [tire], tools, {fuzzyValue: tolerance}).result);
}

export function buildBrowserAssembly(kernel, stockParts, input) {
  // Keep the feature cuts, offsets and wheel mounts aligned with cad/makerfair.py.
  const values = validateCadValues(input);
  const dx = (values.width_base_1 - 60) / 2;
  const dl = values.length_base_1 - 94;
  const dz = values.height_base_1 - 14;
  const changeWheels = ['outer_diameter', 'inner_diameter', 'thickness_wheel', 'wheel_patttern_circle']
    .some(key => values[key] !== cadDefaults[key]);
  const changeStuds = ['circle_row', 'corcle_collumn'].some(key => values[key] !== cadDefaults[key]);
  const wheels = new Map();
  return stockParts.map(part => {
    let {kind, shape, matrix} = part;
    let rebuilt = false;
    const shift = [0, 0, 0];
    if (chassis.has(kind) && (dx || dl || dz || (kind === 'top_plate' && changeStuds))) {
      shape = chassisPart(kernel, part, values, dx, dl, dz);
      matrix = identity;
      rebuilt = true;
    } else if (kind === 'Front_axis' && dx) {
      shape = solid(kernel, stretch(kernel, stretch(kernel, shape, 0, 12, dx), 0, -12, dx, true), part.name);
      rebuilt = true;
    } else if (kind === 'MOSAICO' && dz) {
      shift[2] = dz;
      matrix = matrix.slice();
      matrix[11] += dz;
    } else if (frontParts.has(kind) || rearParts.has(kind)) {
      const rear = rearParts.has(kind);
      const sign = matrix[3] > 0 ? 1 : -1;
      shift[0] = sign * (rear ? Math.max(0, dx) : dx);
      shift[1] = rear ? -dl : 0;
      matrix = matrix.slice();
      matrix[3] += shift[0];
      matrix[7] += shift[1];
      if (changeWheels && (kind === 'front_wheel' || kind === 'rear_wheel')) {
        if (!wheels.has(kind)) wheels.set(kind, solid(kernel, wheelPart(kernel, shape, !rear, values), part.name));
        shape = wheels.get(kind);
        rebuilt = true;
      }
    }
    return {...part, shape, matrix, shift, rebuilt};
  });
}

export function mountedAttachment(kernel, id, step, values) {
  const {stepName: name} = cadAttachments.find(attachment => attachment.id === id);
  const shape = solid(kernel, kernel.importStep(step), name);
  const [x, height, length] = attachmentShift(id, values);
  const matrix = identity.slice();
  matrix[3] += x;
  matrix[7] -= length;
  matrix[11] += height;
  return {name, shape, matrix};
}

export function exportBrowserStep(kernel, parts) {
  const doc = kernel.createXCAFDocument();
  try {
    const root = doc.addShape(kernel.makeCompound([]), {assembly: true, name: cadModelName});
    for (const {name, color, shape, matrix} of parts) {
      const prototype = doc.addShape(shape, {name, color});
      doc.addReference(root, prototype, {matrix, name, color});
    }
    return doc.exportSTEP();
  } finally {
    doc.close();
  }
}
