import wasmUrl from 'occt-wasm/dist/occt-wasm.wasm?url';
import sourceUrl from '../cad/SophiAtom.step.gz?url';

let worker;

async function loadAsset(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('CAD asset HTTP ' + response.status);
  return response.arrayBuffer();
}

export async function browserCadRequest(type, values, {manifest, attachmentFiles = []} = {}) {
  let assets, attachments;
  try {
    attachments = await Promise.all(attachmentFiles.map(async ({id, url}) => ({id, step: await loadAsset(url)})));
    if (!worker) {
      const [wasm, source] = await Promise.all([loadAsset(wasmUrl), loadAsset(sourceUrl)]);
      assets = {wasm, source};
      worker = new Worker(new URL('./browserCad.worker.mjs', import.meta.url), {type: 'module'});
    }
  } catch (error) {
    throw Object.assign(new Error('CAD_BROWSER_UNAVAILABLE'), {detail: error.message});
  }
  return new Promise((resolve, reject) => {
    const active = worker;
    const clear = () => {
      active.removeEventListener('message', onMessage);
      active.removeEventListener('error', onWorkerError);
    };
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
    const transfers = assets ? [assets.wasm, assets.source] : [];
    transfers.push(...attachments.map(({step}) => step));
    active.postMessage({type, values, manifest, assets, attachments}, transfers);
  });
}
