export const cadModelName = 'SophiAtom';
export const cadStepFilename = cadModelName + '.step';

export const cadParameters = [
  {name: 'width_base_1', label: '底座宽度', unit: 'mm', default: 60, min: 58, max: 200},
  {name: 'length_base_1', label: '底座长度', unit: 'mm', default: 94, min: 92, max: 200},
  {name: 'height_base_1', label: '底座高度', unit: 'mm', default: 14, min: 13, max: 22},
  {name: 'outer_diameter', label: '车轮外径', unit: 'mm', default: 33, min: 28, max: 48},
  {name: 'thickness_wheel', label: '车轮厚度', unit: 'mm', default: 14, min: 14, max: 28},
  {name: 'inner_diameter', label: '车轮内径', unit: 'mm', default: 23, min: 17, max: 37},
  {name: 'wheel_patttern_circle', label: '车轮圆周阵列数量', unit: '', default: 10, min: 4, max: 24},
  {name: 'circle_row', label: '凸点行数', unit: '', default: 3, min: 0, max: 5},
  {name: 'corcle_collumn', label: '凸点列数', unit: '', default: 5, min: 1, max: 7},
];
export const cadDefaults = Object.freeze(Object.fromEntries(cadParameters.map(({name, default: value}) => [name, value])));

export const cadAttachments = [
  {id: 'spoiler', stepName: 'Spoiler', description: '安装在车身后部', downloadLabel: '下载尾翼 STEP', paintFallback: '#a6a8b0'},
  {id: 'phoneMount', stepName: 'Phone Mount', description: '安装在顶板凸点上', downloadLabel: '下载手机支架 STEP', paintFallback: '#686f7d'},
];

export function attachmentShift(id, values) {
  const length = values.length_base_1 - cadDefaults.length_base_1;
  // The phone mount follows the center of the stud grid. The spoiler follows the rear edge.
  return [0, values.height_base_1 - cadDefaults.height_base_1, id === 'phoneMount' ? length / 2 : length];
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
  const pitch = Math.max(4.2, result.inner_diameter / 2 - 2.375);
  if (2 * pitch * Math.sin(Math.PI / result.wheel_patttern_circle) < 4) throw new RangeError('CAD_WHEEL_PATTERN');
  return result;
}


export function restoreCadValues(saved) {
  return validateCadValues(Object.fromEntries(cadParameters.map(({name}) => [name, saved?.[name]])));
}
