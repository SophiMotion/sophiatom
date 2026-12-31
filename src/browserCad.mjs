import wasmUrl from 'occt-wasm/dist/occt-wasm.wasm?url';
import sourceUrl from '../cad/SophiAtom.step.gz?url';
import previewUrl from '../cad/SophiAtom-preview.step.gz?url';

let worker;
let previewOnly = false;

async function loadAsset(url, signal) {
  const response = await fetch(url, {signal});
  if (!response.ok) throw new Error('CAD asset HTTP ' + response.status);
  return response.arrayBuffer();
}

export async function browserCadRequest(type, values, {manifest, attachmentFiles = [], signal} = {}) {
  let assets, attachments;
  try {
    attachments = await Promise.all(attachmentFiles.map(async ({id, url}) => ({id, step: await loadAsset(url, signal)})));
    signal?.throwIfAborted();
    // Ordinary edits need only the moving parts. A STEP download upgrades the
    // worker to the full source once, then all later requests reuse that session.
    if (!worker || (previewOnly && type === 'download')) {
      const preview = type === 'preview';
      const [wasm, source] = await Promise.all([loadAsset(wasmUrl, signal), loadAsset(preview ? previewUrl : sourceUrl, signal)]);
      signal?.throwIfAborted();
      assets = {wasm, source, preview};
      const replacement = new Worker(new URL('./browserCad.worker.mjs', import.meta.url), {type: 'module'});
      worker?.terminate();
      previewOnly = preview;
      worker = replacement;
    }
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw Object.assign(new Error('CAD_BROWSER_UNAVAILABLE'), {detail: error.message});
  }
  return new Promise((resolve, reject) => {
    const active = worker;
    const clear = () => {
      active.removeEventListener('message', onMessage);
      active.removeEventListener('error', onWorkerError);
      signal?.removeEventListener('abort', onAbort);
    };
    // Long dense patterns run synchronously inside OCCT. Terminating a stale
    // preview prevents the previous setting blocking newer edits or export.
    function onAbort() {
      clear();
      active.terminate();
      if (worker === active) worker = null;
      reject(signal.reason);
    }
    function onMessage({data: {result, error, detail}}) {
      clear();
      if (error === 'CAD_BROWSER_UNAVAILABLE') {
        active.terminate();
        worker = null;
      }
      if (error) reject(Object.assign(new Error(error), {detail}));
      else resolve(result);
    }
    function onWorkerError(event) {
      clear();
      active.terminate();
      worker = null;
      reject(Object.assign(new Error('CAD_BROWSER_UNAVAILABLE'), {detail: event.message}));
    }
    active.addEventListener('message', onMessage);
    active.addEventListener('error', onWorkerError);
    signal?.addEventListener('abort', onAbort, {once:true});
    const transfers = assets ? [assets.wasm, assets.source] : [];
    transfers.push(...attachments.map(({step}) => step));
    active.postMessage({type, values, manifest, assets, attachments}, transfers);
  });
}
