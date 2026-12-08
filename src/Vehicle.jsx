import {useLanguage} from './i18n.jsx';
import {forwardRef, useEffect, useImperativeHandle, useRef, useState} from 'react';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {adjustmentDelta, modelAssetUrl} from './project.mjs';
import {createBodyCustomizer} from './customizeBody.mjs';
import {createMakerPaint} from './makerAppearance.mjs';
import {cellToWorld, reservedRoofCell, STUD_GRID, topLevel, worldToCell} from './diy.mjs';
import {createDiyMesh} from './diyMeshes.mjs';
import {readCadRoofGrid} from './cadRoofGrid.mjs';
import {createMosaico, MOSAICO_SLOT} from './mosaico.mjs';

const meshLoading = '正在读取装配网格…';
const mmVector = (arr) => new THREE.Vector3(...arr).multiplyScalar(.001);
const partObject = (object, id) => object.getObjectByName(id)
  ?? object.children.find(node => node.userData?.id === id);
const directions = {iso: [-1.55, 1.28, 1.72], top: [0, 1, .001], front: [-1, .05, 0], right: [0, .05, 1]};
const nativeDirections = {...directions, front: [0, .05, -1], right: [1, .05, 0]};

function applyCadGeometry(car, manifest) {
  for (const [id, shift] of Object.entries(manifest.cadShifts ?? {})) {
    partObject(car, id)?.position.add(mmVector(shift));
  }
  for (const [id, {positions, normals, indices}] of Object.entries(manifest.cadMeshes ?? {})) {
    const part = partObject(car, id);
    if (!part) continue;
    let material;
    part.traverse(child => {
      if (child.isMesh) material ??= Array.isArray(child.material) ? child.material[0] : child.material;
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions.slice(), 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.computeBoundingBox();
    geometry.boundingBox.getCenter(part.position);
    geometry.translate(-part.position.x, -part.position.y, -part.position.z);
    part.clear();
    part.add(new THREE.Mesh(geometry, material));
  }
}

function applyAssembly(state, props, includePresentation = true) {
  const {manifest, values, selected, exploded, hidden, motion} = props;
  const assemblyFrame = includePresentation ? props.assemblyFrame : null;
  const {car, parts, center, wheels, outline} = state;
  if (!manifest.nativeCad) {
    state.customizer.apply(values, props.appearance.tireColor, props.appearance.bodyColor);
    updateRoofStuds(state, props.studGrid);
  } else {
    state.makerPaint.apply(props.appearance.makerColors);
  }
  updateBuild(state, props, includePresentation);
  const displaced = new Map();
  for (const adjustment of manifest.adjustments ?? []) {
    if (adjustment.kind === 'radial') continue;
    const gap = adjustmentDelta(adjustment, values);
    for (const id of adjustment.parts) {
      const delta = displaced.get(id) ?? new THREE.Vector3();
      delta.addScaledVector(mmVector(adjustment.axis), gap);
      displaced.set(id, delta);
    }
  }
  for (const [id, part] of parts) {
    part.object.position.copy(part.position);
    part.object.quaternion.copy(part.rotation);
    const placement = assemblyFrame?.get(id);
    part.object.visible = assemblyFrame ? !!placement : !includePresentation || !hidden.includes(id);
    if (placement) {
      part.object.position.x += placement[0];
      part.object.position.y += placement[1];
      part.object.position.z += placement[2];
    }
    const shift = displaced.get(id) ?? new THREE.Vector3();
    const wheel = wheels.get(id);
    if (wheel && includePresentation && motion) {
      const angle = wheel.side === 'left' ? motion.leftAngle : motion.rightAngle;
      const q = new THREE.Quaternion().setFromAxisAngle(wheel.axis, angle * (wheel.rotationSign ?? 1));
      part.object.position.sub(wheel.center).applyQuaternion(q).add(wheel.center);
      part.object.quaternion.premultiply(q);
    }
    part.object.position.add(shift);
    if (state.customizer) part.object.position.add(state.customizer.offsetFor(id));
    if (exploded && includePresentation) {
      const delta = part.center.clone().sub(center);
      if (delta.lengthSq() > .000001) part.object.position.addScaledVector(delta.normalize(), exploded * .022);
    }
  }
  const lid = parts.get(state.lidId);
  if (lid) state.kit.position.copy(lid.object.position).sub(lid.position);
  state.kit.visible = !assemblyFrame && (!includePresentation || !!lid?.object.visible);
  state.ghost.position.copy(state.kit.position);
  car.updateMatrixWorld(true);
  const selectedBrick = props.diy?.selected ? state.kit.getObjectByName(props.diy.selected) : null;
  const selectedPart = includePresentation && (selectedBrick || parts.get(selected)?.object);
  outline.visible = !!selectedPart?.visible;
  if (outline.visible) outline.box.setFromObject(selectedPart);
}

function updateRoofStuds(state, grid) {
  const previous = state.extraStuds;
  const next = grid.extraStuds;
  if (previous === next) return;
  state.extraStuds = next;
  if (previous?.length === next.length && next.every(({col, row}, i) => previous[i].col === col && previous[i].row === row)) return;
  state.studMesh?.removeFromParent();
  state.studMesh?.geometry.dispose();
  state.studMesh = null;
  const lid = state.parts.get('part-0327')?.object;
  if (!lid || !next.length) return;
  const radius = grid.studDiameter / 2000;
  const height = grid.studHeight / 1000;
  const template = new THREE.CylinderGeometry(radius, radius, height, 24, 1);
  const studs = next.map(({col, row}) => {
    const {x, y, z} = cellToWorld(col, row, grid);
    return template.clone().translate(x / 1000, y / 1000 + height / 2, z / 1000);
  });
  const geometry = mergeGeometries(studs);
  template.dispose();
  studs.forEach(stud => stud.dispose());
  state.studMesh = new THREE.Mesh(geometry, lid.material);
  state.studMesh.name = '扩展车顶凸点';
  lid.add(state.studMesh);
}

function updateBuild(state, props, includePresentation) {
  const gridChanged = state.studGrid !== props.studGrid;
  if (state.pieces !== props.pieces || gridChanged) {
    state.pieces = props.pieces;
    state.studGrid = props.studGrid;
    disposeModel(state.bricks);
    state.bricks.clear();
    for (const piece of props.pieces) {
      const brick = createDiyMesh(piece, props.studGrid);
      brick.name = 'diy-' + piece.id;
      state.bricks.add(brick);
    }
  }
  if (state.studMarkers) {
    if (gridChanged) updateStudMarkers(state.studMarkers, props.studGrid);
    state.studMarkers.visible = includePresentation && !!props.diy;
  }
  if (state.mosaico) state.mosaico.visible = props.appearance.mosaico;
  const hover = includePresentation ? props.diy?.ghost : null;
  const key = hover ? JSON.stringify(hover) : '';
  if (state.ghostKey === key && !gridChanged) return;
  state.ghostKey = key;
  disposeModel(state.ghost);
  state.ghost.clear();
  if (!hover) return;
  const mesh = createDiyMesh(hover, props.studGrid);
  mesh.traverse(node => {
    if (!node.material) return;
    node.material.transparent = true;
    node.material.opacity = .45;
    node.material.depthWrite = false;
  });
  state.ghost.add(mesh);
}

function updateStudMarkers(group, grid) {
  disposeModel(group);
  group.clear();
  if (!grid?.studs?.size) return;
  const cells = [...grid.studs].map(key => {
    const [row, col] = key.split(':').map(Number);
    return {row, col};
  }).filter(cell => !reservedRoofCell(cell, grid));
  if (!cells.length) return;
  const radius = grid.studDiameter / 2000;
  const geometry = new THREE.RingGeometry(radius - .00044, radius - .00007, 24).rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({color: '#e0ebff', transparent: true, opacity: .6, depthWrite: false});
  const markers = new THREE.InstancedMesh(geometry, material, cells.length);
  const transform = new THREE.Matrix4();
  cells.forEach(({col, row}, index) => {
    const {x, y, z} = cellToWorld(col, row, grid);
    markers.setMatrixAt(index, transform.makeTranslation(x / 1000, (y + grid.studHeight + .06) / 1000, z / 1000));
  });
  group.add(markers);
}

function copyAssembly(state, props) {
  if (!state?.car) throw new Error('三维模型尚未加载');
  applyAssembly(state, props, false);
  try {
    const copy = state.car.clone(true);
    const hidden = [];
    copy.traverse(node => {if (!node.visible) hidden.push(node);});
    hidden.forEach(node => node.removeFromParent());
    return copy;
  } finally { applyAssembly(state, props); }
}

export default forwardRef(function Vehicle(props, ref) {
  const {t} = useLanguage();
  const host = useRef(null);
  const current = useRef(null);
  const latest = useRef(props);
  latest.current = props;
  const [status, setStatus] = useState(meshLoading);
  useImperativeHandle(ref, () => ({
    view: (name) => current.current?.setView(name),
    pickDiy: (x, y) => current.current?.pickDiy(x, y) ?? null,
    exportMesh: () => new GLTFExporter().parseAsync(copyAssembly(current.current, latest.current), {binary: true, onlyVisible: true, trs: true}),
    exportStl: async () => {
      const {STLExporter} = await import('three/addons/exporters/STLExporter.js');
      const copy = copyAssembly(current.current, latest.current);
      const millimeters = new THREE.Group();
      millimeters.scale.setScalar(1000);
      millimeters.rotation.x = Math.PI / 2;
      millimeters.add(copy);
      millimeters.updateMatrixWorld(true);
      return new STLExporter().parse(millimeters, {binary: true}).buffer;
    },
  }), []);

  useEffect(() => {
    const container = host.current;
    const {manifest} = props;
    setStatus(meshLoading);
    let renderer;
    try { renderer = new THREE.WebGLRenderer({antialias: true}); }
    catch { setStatus('当前浏览器无法启用 WebGL。'); return; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    renderer.setClearColor('#e9edf3');
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.25;
    container.append(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-.15, .15, .15, -.15, .001, 30);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.minZoom = .45;
    controls.maxZoom = 5;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8391a8, 2.1));
    const key = new THREE.DirectionalLight(0xffffff, 2.25);
    key.position.set(2, 3, 2);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xe0efff, 1.1);
    fill.position.set(-2, .8, -2);
    scene.add(fill);
    const grid = new THREE.GridHelper(1, 100, 0xa7b6cc, 0xcfd7e4);
    grid.material.transparent = true;
    grid.material.opacity = .85;
    const outline = new THREE.Box3Helper(new THREE.Box3(), 0x0057ff);
    outline.visible = false;
    scene.add(grid, outline);
    let cancelled = false;
    let half = .14;
    let dirty = true;
    let displayedProps = null;
    let fitKey = '';
    let lengthMeasured = false;
    function fitProjection(width, height) {
      const aspect = width / height;
      const span = half / Math.min(aspect, 1);
      camera.left = -span * width / height;
      camera.right = -camera.left;
      camera.top = span;
      camera.bottom = -span;
      camera.updateProjectionMatrix();
    }
    function resize() {
      const width = Math.max(container.clientWidth, 1);
      const height = Math.max(container.clientHeight, 1);
      fitProjection(width, height);
      renderer.setSize(width, height);
      dirty = true;
    }
    const state = {renderer, outline, parts: new Map(), wheels: new Map(), setView(name) {
      if (!state.car) return;
      const presets = manifest.nativeCad ? nativeDirections : directions;
      const dir = presets[name] ?? presets.iso;
      const target = state.viewCenter ?? state.center;
      camera.position.copy(target).addScaledVector(new THREE.Vector3(...dir), Math.max(half * 4, .4));
      camera.zoom = 1;
      controls.target.copy(target);
      controls.update();
      fitProjection(Math.max(container.clientWidth, 1), Math.max(container.clientHeight, 1));
      dirty = true;
    }};
    current.current = state;
    controls.addEventListener('change', () => { dirty = true; });
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();
    const loader = new GLTFLoader();
    async function loadCar() {
      const asset = await loader.loadAsync(manifest.glbUrl ?? modelAssetUrl(manifest.glb, manifest.source?.sha256));
      const car = asset.scene;
      try {
        if (!cancelled && manifest.attachments?.length) {
          const loaded = await Promise.allSettled(manifest.attachments.map(({glb, sha256}) =>
            loader.loadAsync(modelAssetUrl(glb, sha256))));
          for (const result of loaded) {
            if (result.status === 'fulfilled') car.add(...result.value.scene.children.slice());
          }
          const failure = loaded.find(result => result.status === 'rejected');
          if (failure) throw failure.reason;
        }
      } catch (error) {
        disposeModel(car);
        throw error;
      }
      if (cancelled) { disposeModel(car); return; }
      if (manifest.browserCad || manifest.attachments?.length) applyCadGeometry(car, manifest);
      car.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(car);
      state.center = box.getCenter(new THREE.Vector3());
      state.viewCenter = state.center.clone();
      state.stockGround = box.min.y;
      const size = box.getSize(new THREE.Vector3());
      half = Math.max(size.x, size.y, size.z, .025) * (latest.current.assemblyFrame ? .84 : .72);
      state.car = car;
      state.wheels = new Map((manifest.wheels ?? []).flatMap(wheel => wheel.parts.map(id => [id, {
        ...wheel, center: mmVector(wheel.center), axis: new THREE.Vector3(...wheel.axis).normalize(),
      }])));
      for (const part of manifest.parts) {
        const object = partObject(car, part.id);
        if (!object) continue;
        object.userData.partId = part.id;
        if (manifest.nativeCad && /(?:^|›\s*)Base_level_1(?::\d+)?$/i.test(part.path ?? part.name)) {
          state.basePart = object;
        }
        if (manifest.nativeCad && /(?:^|›\s*)top_plate(?::\d+)?$/i.test(part.path ?? part.name)) {
          state.lidId = part.id;
          if (!latest.current.studGrid) latest.current.onCadRoof?.(manifest, readCadRoofGrid(object, manifest.parts));
        }
        state.parts.set(part.id, {
          object, position: object.position.clone(), rotation: object.quaternion.clone(),
          center: new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3()),
        });
      }
      if (manifest.nativeCad) {
        state.makerPaint = createMakerPaint(manifest.parts, state.parts);
        state.studMarkers = new THREE.Group();
        scene.add(state.studMarkers);
      } else state.customizer = createBodyCustomizer(state.parts);
      state.kit = new THREE.Group();
      state.kit.name = 'DIY 上装';
      state.bricks = new THREE.Group();
      state.ghost = new THREE.Group();
      state.kit.add(state.bricks);
      if (!manifest.nativeCad) {
        state.lidId = 'part-0327';
        state.mosaico = createMosaico();
        const {x, y, z} = cellToWorld(MOSAICO_SLOT.col + (MOSAICO_SLOT.cols - 1) / 2, MOSAICO_SLOT.row + (MOSAICO_SLOT.rows - 1) / 2);
        state.mosaico.position.set(x / 1000, y / 1000, z / 1000);
        state.kit.add(state.mosaico);
      }
      car.add(state.kit);
      scene.add(state.ghost);
      grid.position.set(state.center.x, box.min.y - .001, state.center.z);
      scene.add(car);
      resize();
      state.setView(latest.current.viewPreset ?? 'iso');
      setStatus('');
      latest.current.onReady?.(state.parts.size);
    }
    void loadCar().catch(() => { if (!cancelled) setStatus('装配网格加载失败，请重新打开工作台。'); });

    const pointer = new THREE.Vector2();
    const raycaster = new THREE.Raycaster();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const planeHit = new THREE.Vector3();
    function pointRay(x, y) {
      const rect = renderer.domElement.getBoundingClientRect();
      if (!rect.width || !rect.height || x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return false;
      pointer.set((x - rect.left) / rect.width * 2 - 1, 1 - (y - rect.top) / rect.height * 2);
      raycaster.setFromCamera(pointer, camera);
      return true;
    }
    state.pickDiy = (x, y) => {
      if (!state.kit || !latest.current.studGrid || !pointRay(x, y)) return null;
      const shift = state.kit.position;
      const {pieces: placed, studGrid} = latest.current;
      for (const hit of raycaster.intersectObject(state.bricks, true)) {
        let node = hit.object;
        while (node && !node.userData.diyId) node = node.parent;
        const piece = placed.find(item => item.id === node?.userData.diyId);
        if (!piece || 'diy-' + piece.id === latest.current.diy?.moving) continue;
        const cell = worldToCell((hit.point.x - shift.x) * 1000, (hit.point.z - shift.z) * 1000, studGrid);
        if (cell) return {...cell, level: topLevel(piece), partId: piece.id};
      }
      const pickHeight = studGrid.surfaceY + (studGrid.native ? studGrid.studHeight : 0);
      plane.constant = -(pickHeight / 1000 + shift.y);
      if (!raycaster.ray.intersectPlane(plane, planeHit)) return null;
      return worldToCell((planeHit.x - shift.x) * 1000, (planeHit.z - shift.z) * 1000, studGrid);
    };
    let downX = 0;
    let downY = 0;
    const down = (event) => { downX = event.clientX; downY = event.clientY; };
    const up = (event) => {
      if (!state.car || event.button !== 0 || Math.hypot(event.clientX - downX, event.clientY - downY) > 5) return;
      if (latest.current.diy) {
        latest.current.diy.press(state.pickDiy(event.clientX, event.clientY));
        return;
      }
      if (!latest.current.onSelect || !pointRay(event.clientX, event.clientY)) return;
      for (const hit of raycaster.intersectObject(state.car, true)) {
        let node = hit.object;
        while (node && !node.userData.partId) node = node.parent;
        if (node?.visible) { latest.current.onSelect(node.userData.partId); return; }
      }
      latest.current.onSelect(null);
    };
    const hover = event => {
      if (!event.buttons && latest.current.diy?.placing) latest.current.diy.hover(state.pickDiy(event.clientX, event.clientY));
    };
    const leave = () => latest.current.diy?.hover(null);
    renderer.domElement.addEventListener('pointerdown', down);
    renderer.domElement.addEventListener('pointerup', up);
    renderer.domElement.addEventListener('pointermove', hover);
    renderer.domElement.addEventListener('pointerleave', leave);
    renderer.setAnimationLoop(() => {
      if (state.car && displayedProps !== latest.current) {
        displayedProps = latest.current;
        applyAssembly(state, displayedProps);
        if (!displayedProps.manifest.nativeCad && !displayedProps.assemblyFrame) {
          const {values, appearance, pieces} = displayedProps;
          const ground = state.stockGround - ((values.wheelDiameter ?? 34) - 34) / 2000;
          grid.position.y = ground - .001;
          const roofHeight = Math.max(0, appearance.mosaico ? MOSAICO_SLOT.height : 0, ...pieces.map(piece => topLevel(piece) + STUD_GRID.studHeight));
          const key = [values.bodyLength, values.bodyWidth, roofHeight, values.coverLift].join('|');
          if (key !== fitKey) {
            fitKey = key;
            const upper = (STUD_GRID.surfaceY + STUD_GRID.studHeight + roofHeight + (values.coverLift ?? 0)) / 1000;
            const nextY = (upper + ground) / 2;
            const shift = nextY - state.viewCenter.y;
            state.viewCenter.y = nextY;
            controls.target.y += shift;
            camera.position.y += shift;
            half = Math.max(.076, Math.hypot(values.bodyLength ?? 101, values.bodyWidth ?? 104.75) / 2000 * 1.08, (upper - ground) * .63);
            if (camera.position.distanceTo(controls.target) < half * 2) {
              camera.position.sub(controls.target).setLength(half * 4).add(controls.target);
            }
            resize();
          }
        }
        grid.visible = displayedProps.grid;
        dirty = true;
      }
      controls.update();
      if (dirty) {
        renderer.render(scene, camera);
        dirty = false;
        if (!lengthMeasured && state.basePart && displayedProps?.onLengthRendered) {
          lengthMeasured = true;
          const bounds = new THREE.Box3().setFromObject(state.basePart);
          displayedProps.onLengthRendered(Math.round((bounds.max.z - bounds.min.z) * 100_000) / 100);
        }
      }
    });
    return () => {
      cancelled = true;
      current.current = null;
      observer.disconnect();
      renderer.setAnimationLoop(null);
      controls.dispose();
      state.makerPaint?.dispose();
      if (state.car) disposeModel(state.car);
      if (state.ghost) disposeModel(state.ghost);
      if (state.studMarkers) disposeModel(state.studMarkers);
      grid.geometry.dispose(); grid.material.dispose();
      outline.geometry.dispose(); outline.material.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [props.manifest]);
  useEffect(() => {
    current.current?.renderer.domElement.setAttribute('aria-label', t('舵机小车三维装配，可拖动旋转和滚轮缩放'));
  }, [props.manifest, t]);
  return <><div className="vehicle" ref={host} />
    {status ? <div className="loading">
      {props.manifest.nativeCad && status === meshLoading
        ? <CadProgress message={t("正在加载 CAD 模型…")}/>
        : t(status)}
    </div> : props.cadProgress && <div className="cad-preview-progress-overlay">
      <CadProgress message={t(props.cadProgress)}/>
    </div>}
  </>;
});

function CadProgress({message}) {
  return <div className="cad-preview-progress" role="status">
    <span className="cad-preview-spinner" aria-hidden="true"/>
    <span>{message}</span>
  </div>;
}

function disposeModel(root) {
  const geometries = new Set();
  const materials = new Set();
  root.traverse(node => {
    if (node.geometry) geometries.add(node.geometry);
    if (Array.isArray(node.material)) node.material.forEach(item => materials.add(item));
    else if (node.material) materials.add(node.material);
  });
  geometries.forEach(item => item.dispose());
  materials.forEach(item => item.dispose());
}
