import * as THREE from 'three';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import createOcctLoader from 'occt-import-js';

const labels = {
  Base_level_1: '底座', Front_axis: '前轴', Mini_servo: '微型舵机',
  rear_wheel: '后轮', servo_ear: '舵机连接片',
  front_wheel_bearing_1: '前轮轴承 1', front_wheel_bearing_2: '前轮轴承 2',
  front_wheel: '前轮', middle_base: '中层底座', top_plate: '顶板',
  MOSAICO: 'Mosaico',
};
globalThis.FileReader = class {
  readAsArrayBuffer(blob) { blob.arrayBuffer().then(data => {this.result=data;this.onloadend?.();}); }
};
let occt;

export async function buildCadPreview(bytes, {partIdPrefix = 'fusion-'} = {}) {
  occt ??= createOcctLoader();
  const loader = await occt;
  const model = loader.ReadStepFile(bytes, {linearUnit: 'millimeter', linearDeflectionType: 'absolute_value', linearDeflection: 0.06, angularDeflection: 0.3});
  if (!model.success) throw new Error('Could not read the Fusion STEP file');
  const scene = new THREE.Scene();
  const manifest = {parts: [], wheels: []};
  const mat = new Map();
  const material = (color, group) => {
    const values = color ?? (group === 'drive' ? [.18,.20,.24] : [.65,.66,.69]);
    const key = values.join(',');
    if (!mat.has(key)) mat.set(key,new THREE.MeshStandardMaterial({
      color: new THREE.Color().setRGB(...values, THREE.SRGBColorSpace),
      roughness:.68, metalness:.05, side:THREE.DoubleSide,
    }));
    return mat.get(key);
  };
  function traverse(node, parent = []) {
    const hierarchy = [...parent, node.name].filter(Boolean);
    if (node.meshes.length) {
      const component = hierarchy.map(name => name.replace(/:\d+$/, '')).find(name => Object.hasOwn(labels, name)) ?? node.name;
      const electronics = component === 'MOSAICO' || hierarchy.some(name => name.includes('PCB'));
      const group = electronics ? 'electronics' : /wheel|axis|servo/i.test(component) ? 'drive' : 'structure';
      const name = labels[component] ?? node.name.split('~')[0] ?? 'CAD';
      const id = partIdPrefix + (manifest.parts.length + 1);
      const part = new THREE.Group();part.name=id;
      for (const index of node.meshes) {
        const data = model.meshes[index];
        const g = new THREE.BufferGeometry();
        const positions = data.attributes.position.array;
        const normals = data.attributes.normal?.array;
        const coords = new Float32Array(positions.length);
        const transformedNormals = new Float32Array(normals?.length ?? 0);
        for(let i=0;i<coords.length;i+=3) {
          coords.set([positions[i]/1000, positions[i+2]/1000, -positions[i+1]/1000],i);
          if(normals) transformedNormals.set([normals[i],normals[i+2],-normals[i+1]],i);
        }
        g.setAttribute('position', new THREE.BufferAttribute(coords,3));
        g.setIndex(data.index.array);
        if (normals) g.setAttribute('normal', new THREE.BufferAttribute(transformedNormals,3));
        else g.computeVertexNormals();
        const base = material(data.color,group);
        const materials = [base];
        for (const face of data.brep_faces ?? []) {
          const color = material(face.color ?? data.color,group);
          if (!materials.includes(color)) materials.push(color);
          g.addGroup(face.first * 3, (face.last - face.first + 1) * 3, materials.indexOf(color));
        }
        // CAD contains thousands of individual faces using one shared paint.
        // GLTFExporter otherwise writes every face as a standalone primitive.
        if (materials.length === 1) g.clearGroups();
        part.add(new THREE.Mesh(g, g.groups.length ? materials : base));
      }
      const bounds = new THREE.Box3().setFromObject(part);
      const center = bounds.getCenter(new THREE.Vector3());
      // Keep each pivot at the part center so Studio can animate the wheels.
      part.children.forEach(child => child.geometry.translate(-center.x, -center.y, -center.z));
      part.position.copy(center);
      scene.add(part);
      manifest.parts.push({id,name,path:hierarchy.join(' › '),group,min:bounds.min.clone().multiplyScalar(1000).toArray(),max:bounds.max.clone().multiplyScalar(1000).toArray()});
      if (['front_wheel','rear_wheel'].includes(component)) manifest.wheels.push({
        parts:[id], axis:[1,0,0], rotationSign:-1, side:center.x>0?'right':'left', center:center.clone().multiplyScalar(1000).toArray(),
      });
    }
    node.children.forEach(child=>traverse(child,hierarchy));
  }
  traverse(model.root);
  if (!manifest.parts.length) throw new Error('Missing model parts');
  const glb=await new GLTFExporter().parseAsync(scene,{binary:true});
  return {...manifest, glb: Buffer.from(glb)};
}

