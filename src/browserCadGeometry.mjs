import {BooleanOp} from 'occt-wasm';
import {attachmentShift, cadAttachments, cadDefaults, cadDimensionSeams, cadModelName, cadRearWall, cadStud, cadStudCenters, cadStudProbes, cadWheelDesign, hasCadWheelChange, validateCadValues} from './makerCad.mjs';

const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const zero = {x: 0, y: 0, z: 0};
const limit = 700; // Cutting planes must extend past the new 600 mm chassis.
const tolerance = 1e-6;
const deckSurface = cadStud.deckY;
const {chassisWidth, axleWidth, chassisLength, baseHeight, rearMountStart, rearMountWidth, rearTrimWidth} = cadDimensionSeams;
const chassis = new Set(['Base_level_1', 'middle_base', 'top_plate']);
const frontParts = new Set(['front_wheel_bearing_1', 'front_wheel_bearing_2', 'front_wheel']);
const rearParts = new Set(['Mini_servo', 'servo_ear', 'rear_wheel']);

export function openStockCad(kernel, step, {preview = false} = {}) {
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
    if (parts.length !== (preview ? 17 : 18) || !parts.some(part => part.kind === 'MOSAICO')
      || parts.some(part => part.kind.startsWith('3D_PCB')) === preview) throw new Error('CAD_EXPORT_FAILED');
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

function stretch(kernel, shape, axis, at, delta, keepHigh = false, editBranches) {
  if (Math.abs(delta) < tolerance && !editBranches) return shape;
  const direction = axes[axis];
  const low = at + (keepHigh ? Math.min(delta, 0) : 0);
  const high = at - (keepHigh ? 0 : Math.min(delta, 0));
  let left = kernel.intersect(shape, region(kernel, axis, -limit, low));
  let right = kernel.intersect(shape, region(kernel, axis, high, limit));
  if (editBranches) [left, right] = editBranches(left, right);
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
    const profile = kernel.intersect(editBranches ? fixed : shape, plane);
    for (const face of kernel.getSubShapes(profile, 'face')) {
      tools.push(kernel.extrude(face, ...offset));
    }
  }
  return fuse(kernel, fixed, tools);
}

function resizeWidth(kernel, shape, cut, dx) {
  return stretch(kernel, stretch(kernel, shape, 0, cut, dx), 0, -cut, dx, true);
}

function raiseRearWall(kernel, rear, values, dz) {
  if (dz <= 0) return rear;
  const side = values.width_base_1 / 2 - cadRearWall.width;
  const end = -cadRearWall.stockEnd + cadRearWall.width;
  const strips = [region(kernel, 0, -limit, -side), region(kernel, 0, side, limit),
    kernel.intersect(region(kernel, 1, -limit, end), region(kernel, 0, -side, side))];
  const z = cadDefaults.height_base_1 - cadRearWall.sectionOverlap;
  const plane = kernel.translate(kernel.makeRectangle(2 * limit, 2 * limit), -limit, -limit, z);
  const section = kernel.intersect(rear, plane);
  const extensions = strips.flatMap(strip => kernel.getSubShapes(kernel.intersect(section, strip), 'face')
    .map(face => kernel.extrude(face, 0, 0, dz + cadRearWall.sectionOverlap)));
  return extensions.length ? fuse(kernel, rear, extensions) : rear;
}

function cylinder(kernel, radius, height, z, x = 0, y = 0) {
  return kernel.translate(kernel.makeCylinder(radius, height), x, y, z);
}

function upperPlate(kernel, plate, values) {
  // Classify the full grid with a single intersector. Independent solid
  // classifiers per probe are especially costly on the 600 mm deck.
  const centers = cadStudCenters(values);
  const rays = centers.flatMap(([x, z]) => cadStudProbes.map(([dx, dz]) => ({
    origin: {x: x + dx, y: -(z + dz), z: deckSurface + .1},
    direction: {x: 0, y: 0, z: -.15},
  })));
  const support = kernel.castRays(plate, rays, tolerance);
  const studs = [];
  for (const [index, [x, z]] of centers.entries()) {
    if (cadStudProbes.every((_, probe) => support[index * cadStudProbes.length + probe])) {
      studs.push(cylinder(kernel, cadStud.radius, cadStud.height + .03, deckSurface - .03, x, -z));
    }
  }
  if (!studs.length) throw new Error('CAD_STUD_SPACE');
  if (studs.length > 512) {
    // One face with thousands of circular boundaries overwhelms the WASM
    // tessellator. Imprint lines halfway between rows *on* the deck, so the
    // solid stays intact and each coplanar face has a bounded hole count.
    const seams = [];
    for (let row = -values.circle_row + 4; row <= values.circle_row; row += 4) {
      const x = (row - .5) * cadStud.pitch;
      seams.push(kernel.makeLineEdge({x, y: -limit, z: deckSurface}, {x, y: limit, z: deckSurface}));
    }
    const divided = solid(kernel, kernel.split(plate, seams), 'top_plate');
    // Deliberately keep the subdivisions instead of unifying coplanar faces.
    return kernel.booleanOp(BooleanOp.Fuse, [divided], studs, {fuzzyValue: tolerance}).result;
  }
  return fuse(kernel, plate, studs);
}

function chassisPart(kernel, part, values, dx, dl, dz) {
  const {kind, matrix, name} = part;
  let shape = kernel.located(part.shape, matrix);
  if (kind === 'Base_level_1') {
    // Keep the rear screw seats and servo pockets in the same rigid mounting region.
    const rearCut = dx < 0 ? rearTrimWidth : rearMountWidth;
    shape = stretch(kernel, shape, 1, -rearMountStart, dl, true, (rear, front) => {
      const trim = dz < 0 ? kernel.intersect(rear, region(kernel, 2, -limit, values.height_base_1)) : rear;
      return [raiseRearWall(kernel, resizeWidth(kernel, trim, rearCut, dx), values, dz),
        stretch(kernel, resizeWidth(kernel, front, chassisWidth, dx), 2, baseHeight, dz)];
    });
    return solid(kernel, shape, name);
  }
  const newPattern = kind === 'top_plate' && (dx || dl ||
    values.circle_row !== cadDefaults.circle_row || values.corcle_collumn !== cadDefaults.corcle_collumn);
  if (newPattern) shape = kernel.intersect(shape, region(kernel, 2, -limit, deckSurface));
  if (dx || dl) {
    shape = resizeWidth(kernel, shape, chassisWidth, dx);
    shape = stretch(kernel, shape, 1, -chassisLength, dl, true);
  }
  if (newPattern) shape = upperPlate(kernel, solid(kernel, shape, name), values);
  if (dz) shape = kernel.translate(shape, 0, 0, dz);
  return solid(kernel, shape, name);
}

function wheelPart(kernel, input, front, values) {
  const {radius: outside, inside, thickness: height, count, spacing, holes, holeRadius, shoulder, treadBand} = cadWheelDesign(values);
  const rimStart = height - 4;
  const blank = kernel.makeCylinder(outside, height);
  const edges = kernel.getSubShapes(blank, 'edge').filter(edge => kernel.curveType(edge) === 'circle');
  let tire = kernel.fillet(blank, edges, shoulder);
  const bowl = kernel.translate(kernel.makeCone(6.75, inside, rimStart - 2), 0, 0, 2);
  tire = kernel.cutAll(tire, [bowl, cylinder(kernel, inside, 4.1, rimStart)]);
  const socket = kernel.intersect(input, cylinder(kernel, 6.2, 6, 0));
  const mount = front ? socket : fuse(kernel, socket, [kernel.intersect(input, region(kernel, 2, -4, 0))]);
  const hubPieces = [mount];
  if (front) {
    // Join the stock hub to the web below the wheel bowl while leaving the axle cavity open.
    hubPieces.push(kernel.cut(cylinder(kernel, 6.3, .9, .55), cylinder(kernel, 4.3, .92, .54)));
  }
  tire = fuse(kernel, kernel.cut(tire, cylinder(kernel, 6.18, 6.01, -.01)), hubPieces);
  const tools = holes.map(([x, y]) => cylinder(kernel, holeRadius, height, front ? -.02 : 2, x, y));
  const grooveRadius = outside + 2 - Math.min(1, outside * .06);
  const grooveSpacing = Math.min(spacing * .21, 1.59 / outside);
  const phase = front ? Math.PI : Math.PI / 2;
  for (let i = 0; i < count; i++) {
    for (const offset of [-grooveSpacing, grooveSpacing]) {
      const angle = i * spacing + phase + offset;
      tools.push(cylinder(kernel, 2, height - 2 * treadBand, treadBand,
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
  const changeWheels = hasCadWheelChange(cadDefaults, values);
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
      shape = solid(kernel, stretch(kernel, stretch(kernel, shape, 0, axleWidth, dx), 0, -axleWidth, dx, true), part.name);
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
