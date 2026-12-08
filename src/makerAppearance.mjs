import {cadAttachments} from './makerCad.mjs';

export const makerPaintZones = [
  {id: 'lower', label: '下层底盘', fallback: '#000000', components: ['base_level_1']},
  {id: 'middle', label: '中层底盘', fallback: '#ebebe5', components: ['middle_base']},
  {id: 'top', label: '顶板', fallback: '#0001ff', components: ['top_plate']},
  {id: 'wheels', label: '车轮', fallback: '#ebebe5', components: ['front_wheel', 'rear_wheel']},
];

const paintZones = [...makerPaintZones, ...cadAttachments.map(({id, stepName}) => ({
  id, components: [stepName.toLowerCase()],
}))];

const zoneByComponent = new Map(paintZones.flatMap(({id, components}) =>
  components.map(component => [component, id])));

export function normalizePaintColor(value) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null;
}

export function normalizeMakerColors(input) {
  return Object.fromEntries(paintZones.map(({id}) => [id, normalizePaintColor(input?.[id])]));
}

export function createMakerPaint(parts, objects) {
  const groups = new Map(paintZones.map(({id}) => [id, {
    entries: [], copies: new Map(), color: null,
  }]));
  for (const {id, path} of parts) {
    const component = path?.split('›').at(-1).trim().replace(/:\d+$/, '').toLowerCase();
    const group = groups.get(zoneByComponent.get(component));
    if (!group) continue;
    objects.get(id)?.object.traverse(node => {
      if (node.isMesh && node.material) group.entries.push({node, stock: node.material});
    });
  }

  function apply(colors) {
    for (const [id, group] of groups) {
      const color = colors[id];
      if (color === group.color) continue;
      group.color = color;

      const paintMaterial = stock => {
        if (!stock.color) return stock;
        if (!group.copies.has(stock)) {
          const copy = stock.clone();
          copy.vertexColors = false;
          group.copies.set(stock, copy);
        }
        return group.copies.get(stock);
      };

      for (const {node, stock} of group.entries) {
        if (!color) node.material = stock;
        else node.material = Array.isArray(stock) ? stock.map(paintMaterial) : paintMaterial(stock);
      }
      if (color) for (const copy of group.copies.values()) copy.color.set(color);
    }
  }

  function dispose() {
    apply(normalizeMakerColors());
    for (const {copies} of groups.values()) {
      for (const copy of copies.values()) copy.dispose();
      copies.clear();
    }
  }

  return {apply, dispose};
}
