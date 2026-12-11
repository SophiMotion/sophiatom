export const assemblySteps = [
  {
    title: '下层底盘',
    detail: '先放置下层底盘，后续零件都以它为基准。',
    parts: [['base_level_1', 0, .023]],
  },
  {
    title: '前轴',
    detail: '将前轴对准底盘前端的安装位置。',
    parts: [['front_axis', 0, .031]],
  },
  {
    title: '后部舵机',
    detail: '将两个舵机分别放入底盘后部的安装位置。',
    parts: [['mini_servo', 0, .038]],
  },
  {
    title: '后轮组件',
    detail: '观察舵机连接片和后轮依次对准两侧的舵机轴。',
    parts: [['servo_ear', 0, .028, true], ['rear_wheel', .27, .040, true]],
  },
  {
    title: '前轮组件',
    detail: '观察轴承和前轮如何在前轴两侧对齐。',
    parts: [
      ['front_wheel_bearing_1', 0, .026, true],
      ['front_wheel', .23, .038, true],
      ['front_wheel_bearing_2', .46, .038, true],
    ],
  },
  {
    title: '控制电路板',
    detail: '将控制板对准底盘中央的安装位置。',
    parts: [['controller', 0, .040]],
  },
  {
    title: '中层底盘',
    detail: '将中层底盘从上方对准下层底盘。',
    parts: [['middle_base', 0, .042]],
  },
  {
    title: '顶板',
    detail: '将顶板的开槽对准车身前端，再把顶板放到中层底盘上。',
    parts: [['top_plate', 0, .042]],
  },
  {
    title: '安装 Mosaico',
    detail: '将 Mosaico 从上方插入顶板前端的开槽。',
    parts: [['mosaico', 0, .055]],
  },
];

const accessorySteps = [
  {
    title: '安装尾翼',
    detail: '将尾翼放到顶板后部的安装位置。',
    parts: [['spoiler', 0, .045]],
  },
  {
    title: '安装手机支架',
    detail: '将支架底部的插孔对准顶板凸点，然后从上方装入。',
    parts: [['phone mount', 0, .055]],
  },
];

function componentName({path, name}) {
  return (path ?? name).split('›').at(-1).trim().replace(/:\d+$/, '').toLowerCase();
}

export function assemblyStepsFor(parts) {
  const components = new Set(parts.map(componentName));
  return [...assemblySteps, ...accessorySteps.filter(step => components.has(step.parts[0][0]))];
}

export function assemblyTimeline(parts, steps = assemblyStepsFor(parts)) {
  const placements = new Map(steps.flatMap(({parts}, step) =>
    parts.map(([name, delay, distance, sideways]) => [name, {step, delay, distance, sideways}])));
  return parts.map(({id, path, name, min, max}) => {
    const component = componentName({path, name});
    const match = component.startsWith('3d_pcb') ? 'controller' : component;
    const {step, delay, distance, sideways} = placements.get(match)
      ?? {step: assemblySteps.length - 1, delay: 0, distance: .025};
    const offset = sideways
      ? [(min[0] + max[0] < 0 ? -1 : 1) * distance, 0, 0]
      : [0, distance, 0];
    return {id, step, delay, offset};
  });
}

export function assemblyFrame(timeline, position) {
  const frame = new Map();
  for (const {id, step, delay, offset} of timeline) {
    const progress = position - step;
    if (progress < delay) continue;
    if (progress >= 1) {
      frame.set(id, [0, 0, 0]);
      continue;
    }
    const t = (progress - delay) / (1 - delay);
    const remaining = 1 - t * t * (3 - 2 * t);
    frame.set(id, offset.map(axis => axis * remaining));
  }
  return frame;
}

export function assemblyPlaybackPosition(from, to, elapsed, durationPerStep) {
  return Math.min(to, from + Math.max(0, elapsed) / durationPerStep);
}
