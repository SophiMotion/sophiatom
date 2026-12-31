import {CylinderGeometry, InstancedMesh, Matrix4, Ray, Vector3} from 'three';
import {MeshBVH} from 'three-mesh-bvh';
import {cadDefaults, cadParameters, cadStud, cadStudCenters, cadStudProbes} from './makerCad.mjs';

const mm = .001;
const down = new Vector3(0, -1, 0);
const maxCount = key => cadParameters.find(({name}) => name === key).max;
const maxStuds = (2 * maxCount('circle_row') + 1) * 2 * maxCount('corcle_collumn');

export function createCadRoofPreview(plate, values) {
  const deck = (cadStud.deckY + values.height_base_1 - cadDefaults.height_base_1) * mm;
  const meshes = [];
  plate.traverse(node => {
    if (node.isMesh && node.geometry.hasAttribute('position')) {
      meshes.push({node, stock: node.geometry, world: node.matrixWorld.clone()});
    }
  });
  if (!meshes.length) return null;

  const toPlate = plate.matrixWorld.clone().invert();
  const ray = new Ray();
  const point = new Vector3();
  const matrix = new Matrix4();
  let studs;
  let lastValues;

  function prepare() {
    for (const mesh of meshes) {
      mesh.inverse = mesh.world.clone().invert();
      mesh.flat = mesh.stock.clone();
      const positions = mesh.flat.getAttribute('position');
      for (let i = 0; i < positions.count; i++) {
        point.fromBufferAttribute(positions, i).applyMatrix4(mesh.world);
        if (point.y <= deck) continue;
        point.y = deck;
        point.applyMatrix4(mesh.inverse);
        positions.setXYZ(i, point.x, point.y, point.z);
      }
      mesh.flat.computeBoundingBox();
      mesh.flat.computeBoundingSphere();
      mesh.tree = new MeshBVH(mesh.flat, {indirect: true});
    }
    const geometry = new CylinderGeometry(cadStud.radius * mm, cadStud.radius * mm, cadStud.height * mm, 24);
    studs = new InstancedMesh(geometry, meshes[0].node.material, maxStuds);
    studs.frustumCulled = false;
  }

  function supported(x, z) {
    return meshes.some(({tree, inverse, world}) => {
      ray.origin.set(x, deck + .002, z);
      ray.direction.copy(down);
      ray.applyMatrix4(inverse);
      const hit = tree.raycastFirst(ray);
      return hit && Math.abs(hit.point.applyMatrix4(world).y - deck) < .0001;
    });
  }

  function apply(next, transform) {
    if (!next) {
      if (!lastValues) return;
      lastValues = null;
      studs.removeFromParent();
      for (const {node, stock} of meshes) node.geometry = stock;
      return;
    }
    if (!studs) prepare();
    studs.material = meshes[0].node.material;
    if (lastValues === next) return;
    for (const {node, flat} of meshes) node.geometry = flat;
    plate.add(studs);
    lastValues = next;
    const sx = transform?.scale[0] ?? 1;
    const sz = transform?.scale[2] ?? 1;
    const dx = transform?.offset[0] ?? 0;
    const dz = transform?.offset[2] ?? 0;
    const xBefore = x => (x - dx) * mm / sx;
    const zBefore = z => (z - dz) * mm / sz;
    let count = 0;
    for (const [x, z] of cadStudCenters(next)) {
      if (!cadStudProbes.every(([ox, oz]) => supported(xBefore(x + ox), zBefore(z + oz)))) continue;
      point.set(xBefore(x), deck + cadStud.height * mm / 2, zBefore(z)).applyMatrix4(toPlate);
      matrix.makeScale(1 / sx, 1, 1 / sz).setPosition(point);
      studs.setMatrixAt(count++, matrix);
    }
    studs.count = count;
    studs.instanceMatrix.needsUpdate = true;
    studs.computeBoundingBox();
  }

  function dispose() {
    apply(null);
    if (!studs) return;
    studs.geometry.dispose();
    studs.dispose();
    for (const {flat} of meshes) flat.dispose();
  }
  return {apply, dispose};
}
