export const cadModelName = 'SophiAtom';
export const cadStepFilename = cadModelName + '.step';

export const cadParameters = [
  {name: 'width_base_1', label: '底座宽度', unit: 'mm', default: 60, min: 58, max: 600},
  {name: 'length_base_1', label: '底座长度', unit: 'mm', default: 94, min: 92, max: 600},
  {name: 'height_base_1', label: '底座高度', unit: 'mm', default: 14, min: 13, max: 66},
  {name: 'outer_diameter', label: '车轮外径', unit: 'mm', default: 33, min: 28, max: 144},
  {name: 'thickness_wheel', label: '车轮厚度', unit: 'mm', default: 14, min: 14, max: 84},
  {name: 'inner_diameter', label: '车轮内径', unit: 'mm', default: 23, min: 17, max: 111},
  {name: 'wheel_patttern_circle', label: '车轮圆周阵列数量', unit: '', default: 10, min: 4, max: 72},
  {name: 'circle_row', label: '凸点行数', unit: '', default: 3, min: 0, max: 36},
  {name: 'corcle_collumn', label: '凸点列数', unit: '', default: 5, min: 1, max: 33},
];
export const cadDefaults = Object.freeze(Object.fromEntries(cadParameters.map(({name, default: value}) => [name, value])));

export const cadStud = {pitch: 8, radius: 2.4, height: 1.8, deckY: 37, clearance: 2.55};
const halfSeam = 3.75;
const stockDeckCenter = 21.512655575311;
const studCounts = {
  width_base_1: 'circle_row',
  length_base_1: 'corcle_collumn',
};

export function cadStudCountLimit(name, dimension) {
  return Math.floor((dimension / 2 - cadStud.clearance - (name === 'length_base_1' ? halfSeam : 0)) / cadStud.pitch);
}

export function resizeCadStudCount(values, dimension) {
  const name = studCounts[dimension];
  if (!name || !Number.isFinite(values[dimension])) return values;
  const parameter = cadParameters.find(parameter => parameter.name === name);
  const limit = cadStudCountLimit(dimension, values[dimension]);
  return {...values, [name]: Math.max(parameter.min, Math.min(limit, parameter.max))};
}

export function cadStudCenters(values) {
  const center = stockDeckCenter + (values.length_base_1 - cadDefaults.length_base_1) / 2;
  const rows = values.circle_row;
  const columns = values.corcle_collumn;
  const result = [];
  for (let row = -rows; row <= rows; row++) {
    for (let index = 0; index <= columns; index++) {
      result.push([row * cadStud.pitch, center + halfSeam + index * cadStud.pitch]);
    }
    for (let index = 0; index < columns - 1; index++) {
      result.push([row * cadStud.pitch, center - halfSeam - index * cadStud.pitch]);
    }
  }
  return result;
}

export const cadStudProbes = [[0, 0], ...Array.from({length: 8}, (_, index) => {
  const angle = index * Math.PI / 4;
  return [cadStud.clearance * Math.cos(angle), cadStud.clearance * Math.sin(angle)];
})];

export const cadAttachments = [
  {id: 'spoiler', stepName: 'Spoiler', description: '安装在车身后部', downloadLabel: '下载尾翼 STEP', paintFallback: '#a6a8b0'},
  {id: 'phoneMount', stepName: 'Phone Mount', description: '安装在顶板凸点上', downloadLabel: '下载手机支架 STEP', paintFallback: '#686f7d'},
];

export function attachmentShift(id, values) {
  const length = values.length_base_1 - cadDefaults.length_base_1;
  // The phone mount follows the center of the stud grid. The spoiler follows the rear edge.
  return [0, values.height_base_1 - cadDefaults.height_base_1, id === 'phoneMount' ? length / 2 : length];
}

export const cadDimensionSeams = {
  chassisWidth: 25.15, axleWidth: 12, chassisLength: 27, baseHeight: 12.25,
  rearMountStart: 23, rearMountWidth: 2, rearTrimWidth: 28,
};
export const cadRearWall = {stockEnd: 68.512655575311, width: 3, sectionOverlap: .2};

const wheelParameterNames = ['outer_diameter', 'thickness_wheel', 'inner_diameter', 'wheel_patttern_circle'];

export function hasCadWheelChange(from, to) {
  return wheelParameterNames.some(name => from[name] !== to[name]);
}

export function cadWheelDesign(values) {
  const radius = values.outer_diameter / 2;
  const inside = values.inner_diameter / 2;
  const count = values.wheel_patttern_circle;
  const spacing = 2 * Math.PI / count;
  const patternRadius = inside - 2.375;
  const holes = Array.from({length: count}, (_, i) => {
    const angle = (i + .5) * spacing;
    return [patternRadius * Math.cos(angle), patternRadius * Math.sin(angle)];
  });
  // Keep at least 0.25 mm between adjacent bores in dense patterns.
  const holeRadius = Math.min(1.975, patternRadius * Math.sin(spacing / 2) - .125);
  return {radius, inside, thickness: values.thickness_wheel, count, spacing, holes, holeRadius, shoulder: 1.5, treadBand: 1.85};
}
const frontParts = new Set(['front_wheel_bearing_1', 'front_wheel_bearing_2', 'front_wheel']);
const rearParts = new Set(['Mini_servo', 'servo_ear', 'rear_wheel']);

// Transform the displayed mesh in viewport millimeters while the CAD kernel rebuilds it.
export function cadPreviewTransform(part, from, to, attachment) {
  const width = to.width_base_1 - from.width_base_1;
  const length = to.length_base_1 - from.length_base_1;
  const height = to.height_base_1 - from.height_base_1;
  const {min, max} = part;
  const kind = part.path.split('›').at(-1).trim().replace(/:\d+$/, '');
  const scale = [1, 1, 1];
  const shift = [0, 0, 0];
  const center = min.map((value, axis) => (value + max[axis]) / 2);
  const anchor = center.slice();
  if (attachment) {
    const previous = attachmentShift(attachment, from);
    const next = attachmentShift(attachment, to);
    return {scale, offset: next.map((value, axis) => value - previous[axis])};
  }
  if (kind === 'top_plate') {
    scale[0] += width / (max[0] - min[0]);
    scale[2] += length / (max[2] - min[2]);
    anchor[2] = min[2];
    shift[1] = height;
  } else if (kind === 'middle_base' || kind === 'MOSAICO') {
    shift[1] = height;
  } else if (frontParts.has(kind) || rearParts.has(kind)) {
    const rear = rearParts.has(kind);
    const sign = Math.sign(center[0]);
    const rearOffset = width => Math.max(0, width - cadDefaults.width_base_1) / 2;
    shift[0] = sign * (rear ? rearOffset(to.width_base_1) - rearOffset(from.width_base_1) : width / 2);
    shift[2] = rear ? length : 0;
  }
  if (scale.every(value => value === 1) && shift.every(value => value === 0)) return null;
  return {scale, offset: shift.map((value, axis) => value + anchor[axis] * (1 - scale[axis]))};
}

export function hasCadPreviewChange(from, to) {
  return hasCadWheelChange(from, to) || ['width_base_1', 'length_base_1', 'height_base_1', 'circle_row', 'corcle_collumn']
    .some(name => from[name] !== to[name]);
}

export function withAttachments(model, attachments) {
  if (!model || !attachments.length) return model;
  const cadShifts = {...model.cadShifts};
  const parts = attachments.map(({id, part}) => {
    const shift = attachmentShift(id, model.values);
    cadShifts[part.id] = shift;
    return {
      ...part,
      min: part.min.map((value, axis) => value + shift[axis]),
      max: part.max.map((value, axis) => value + shift[axis]),
    };
  });
  return {
    ...model,
    attachments,
    parts: [...model.parts, ...parts],
    cadShifts,
  };
}

export function validateCadValues(input) {
  if (!input || typeof input !== 'object' || Object.keys(input).length !== cadParameters.length) {
    throw new RangeError('请填写所有可编辑的 Fusion 参数。');
  }
  const result = {};
  for (const {name, unit, label, min, max} of cadParameters) {
    const value = Object.hasOwn(input, name) ? input[name] : undefined;
    const accepted = value >= min && value <= max && (unit || Number.isInteger(value));
    if (!Number.isFinite(value) || !accepted) throw new RangeError(label);
    result[name] = value;
  }
  if (result.outer_diameter - result.inner_diameter < 4) throw new RangeError('CAD_WHEEL_WALL');
  if (2 * (8 * result.circle_row + 2.4) > result.width_base_1
    || 2 * (3.75 + 8 * result.corcle_collumn + 2.4) > result.length_base_1) {
    throw new RangeError('CAD_STUD_SPACE');
  }
  return result;
}


export function restoreCadValues(saved) {
  return validateCadValues(Object.fromEntries(cadParameters.map(({name}) => [name, saved?.[name]])));
}
