import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {modelAssetUrl} from './project.mjs';

// Cache immutable templates (and in-flight requests) across workspace views.
// A clone gets its own scene graph so a wheel turn, paint change, or CAD
// substitution cannot leak into another view. The source buffers stay shared.
const templates = new Map();
const loader = new GLTFLoader();

async function fetchScene(url, previewUrl) {
  if (previewUrl && typeof DecompressionStream === 'function') {
    try {
      const response = await fetch(previewUrl);
      if (!response.ok) throw new Error('Preview unavailable');
      const bytes = await response.arrayBuffer();
      // Some static hosts automatically decompress .gz resources.
      const header = new Uint8Array(bytes, 0, 2);
      const glb = header[0] === 0x1f && header[1] === 0x8b
        ? await new Response(new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
        : bytes;
      return (await loader.parseAsync(glb, '')).scene;
    } catch { /* Older deployments still have the original, uncompressed GLB. */ }
  }
  return (await loader.loadAsync(url)).scene;
}

export function cadTemplate({glbUrl, glb, source, sha256, previewGlb}) {
  const version = sha256 ?? source?.sha256;
  const url = glbUrl ?? modelAssetUrl(glb, version);
  const key = !glbUrl && previewGlb ? modelAssetUrl(previewGlb, version) : url;
  let pending = templates.get(key);
  if (!pending) {
    pending = fetchScene(url, key === url ? null : key);
    pending.catch(() => {
      if (templates.get(key) === pending) templates.delete(key);
    });
  }
  templates.delete(key);
  templates.set(key, pending);
  if (templates.size > 5) templates.delete(templates.keys().next().value);
  return pending;
}
