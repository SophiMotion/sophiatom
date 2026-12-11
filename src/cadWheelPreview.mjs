import {ExtrudeGeometry, LatheGeometry, Mesh, Path, Shape, Vector2} from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {cadWheelDesign, hasCadWheelChange} from './makerCad.mjs';

export function buildCadWheelPreviewGeometry(values) {
  const {radius, inside, thickness, shoulder, holes, holeRadius} = cadWheelDesign(values);
  const webTop = thickness - 5;
  const webRadius = inside - .3;
  const profile = [
    [webRadius, 0], [radius - shoulder, 0], [radius - .44, .44], [radius, shoulder],
    [radius, thickness - shoulder], [radius - .44, thickness - .44], [radius - shoulder, thickness],
    [inside, thickness], [webRadius, webTop], [webRadius, 0],
  ];
  const lathe = new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), 96);
  const tread = lathe.toNonIndexed();
  lathe.dispose();
  const face = new Shape();
  face.absarc(0, 0, webRadius + .08, 0, Math.PI * 2);
  for (const [x, y] of holes) {
    const hole = new Path();
    hole.absarc(x, y, holeRadius, 0, Math.PI * 2, true);
    face.holes.push(hole);
  }
  const web = new ExtrudeGeometry(face, {depth: webTop, bevelEnabled: false, curveSegments: 20});
  web.rotateX(-Math.PI / 2);
  const result = mergeGeometries([tread, web]);
  tread.dispose();
  web.dispose();
  result.scale(.001, .001, .001);
  result.computeBoundingSphere();
  return result;
}

export function createCadWheelPreview(wheels, parts, manifest) {
  const entries = manifest.parts.flatMap(({id, path, min, max}) => {
    const part = parts.get(id);
    const wheel = wheels.get(id);
    if (!part || !wheel) return [];
    const {object, position} = part;
    let source;
    object.traverse(node => {if (node.isMesh) source ??= node;});
    if (!source) return [];
    const sign = wheel.side === 'right' ? 1 : -1;
    const rear = /(?:^|›\s*)rear_wheel(?::\d+)?$/i.test(path);
    const mesh = new Mesh(source.geometry, Array.isArray(source.material) ? source.material[0] : source.material);
    const origin = (sign > 0 ? min[0] : max[0]) + (rear ? sign * 4 : 0);
    mesh.position.set(origin * .001 - position.x, wheel.center.y - position.y, wheel.center.z - position.z);
    mesh.rotation.z = -sign * Math.PI / 2;
    return [{object, mesh, source, stock: object.children.slice()}];
  });
  let geometry;
  let current;

  function apply(values) {
    const active = values && hasCadWheelChange(manifest.values, values);
    if (!active) {
      if (geometry) {
        for (const {object, mesh, stock} of entries) {
          mesh.removeFromParent();
          object.add(...stock);
        }
        geometry.dispose();
        geometry = null;
      }
      current = null;
      return;
    }
    if (!current || hasCadWheelChange(current, values)) {
      const nextGeometry = buildCadWheelPreviewGeometry(values);
      for (const {object, mesh, stock} of entries) {
        object.remove(...stock);
        mesh.geometry = nextGeometry;
        object.add(mesh);
      }
      geometry?.dispose();
      geometry = nextGeometry;
      current = values;
    }
    for (const {mesh, source} of entries) mesh.material = Array.isArray(source.material) ? source.material[0] : source.material;
  }
  return {apply, dispose: () => apply(null)};
}
