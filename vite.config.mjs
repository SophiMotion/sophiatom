import {randomUUID} from 'node:crypto';
import {readFile, rename, rm, writeFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';

const stockArchive = new URL('./cad/SophiAtom.step.gz', import.meta.url);
const stockStep = new URL('./public/model/SophiAtom.step', import.meta.url);

const prepareStockStep = {
  name: 'prepare-sophiatom-step',
  async configResolved() {
    const model = gunzipSync(await readFile(stockArchive));
    const previous = await readFile(stockStep).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (previous?.equals(model)) return;
    const temporary = new URL('./cad/.SophiAtom-' + randomUUID() + '.step.tmp', import.meta.url);
    try {
      await writeFile(temporary, model);
      await rename(temporary, stockStep);
    } finally {
      await rm(temporary, {force: true});
    }
  },
};

const cadLicenses = {
  name: 'browser-cad-licenses',
  async generateBundle() {
    for (const name of ['LICENSE-MIT', 'LICENSE_LGPL_21.txt', 'OCCT_LGPL_EXCEPTION.txt', 'LICENSE_RAPIDJSON.txt', 'SOURCE.txt']) {
      const source = await readFile(new URL('./node_modules/occt-wasm/' + name, import.meta.url));
      this.emitFile({type: 'asset', fileName: 'licenses/occt-wasm/' + name, source});
    }
  },
};

export default defineConfig({
  base: './', server: {watch:{ignored:['**/.firmware-build/**']}}, plugins: [prepareStockStep, react(), cadLicenses],
  build: {cssCodeSplit:false, modulePreload:false, target: 'es2022', chunkSizeWarningLimit: 650, rollupOptions: {output: {
    manualChunks: {three: ['three', 'three/addons/controls/OrbitControls.js', 'three/addons/loaders/GLTFLoader.js']},
  }}},
});


