import {bodyParameters} from './customizeBody.mjs';
import {normalizeMakerColors, normalizePaintColor} from './makerAppearance.mjs';

export const base = import.meta.env?.BASE_URL ?? './';
export const modelAssetUrl = (file, version) => base + 'model/' + file + (version ? '?v=' + version : '');
export const routes = ['structure', 'assembly', 'appearance', 'motion', 'export'];
export function getValues(manifest, supplied = {}) {
  const result = {};
  for (const adjustment of [...bodyParameters, ...(manifest?.adjustments ?? []).filter(item => item.kind !== 'radial')]) {
    const next = supplied?.[adjustment.id] ?? (adjustment.id === 'wheelDiameter' ? supplied?.tireDiameter : undefined);
    result[adjustment.id] = typeof next === 'number' && Number.isFinite(next) && next >= adjustment.min && next <= adjustment.max
      ? next : adjustment.default;
  }
  return result;
}
export function adjustmentDelta(adjustment, values) {
  return (values[adjustment.id] ?? adjustment.default) - adjustment.default;
}
export const bodyColors = [
  ['钴蓝', '#245ad2'], ['暖橙', '#cf5c2c'], ['松绿', '#228166'], ['莓红', '#b0385f'], ['砂白', '#ddd3bd'],
];
export const tireColors = [
  ['石墨黑', '#25272b'], ['钴蓝', '#2556c9'], ['橙红', '#bb452d'],
  ['松绿', '#228166'], ['砂白', '#d9d1bd'],
];
export function normalizeAppearance(input) {
  return {
    tireColor: normalizePaintColor(input?.tireColor),
    bodyColor: normalizePaintColor(input?.bodyColor),
    makerColors: normalizeMakerColors(input?.makerColors),
    expandStuds: input?.expandStuds !== false,
    mosaico: input?.mosaico === true,
    spoiler: input?.spoiler === true,
    phoneMount: input?.phoneMount === true,
  };
}
export function saveFile(name, data, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([data], {type}));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
export function readDraft() {
  try {
    const draft = JSON.parse(localStorage.getItem('sophimotion-servo-car-v1'));
    return [1, 2].includes(draft?.version) ? draft : {};
  } catch {
    return {};
  }
}
export function storeDraft(draft) {
  try { localStorage.setItem('sophimotion-servo-car-v1', JSON.stringify(draft)); }
  catch { /* The workspace still works when persistence is unavailable. */ }
}

export const pictureUrl = path => globalThis.sophiPicture?.(path) ?? base + path;
export async function downloadAsset(url) {
  try {
    if(location.protocol === "file:" && url.includes("downloads/servo-workshop.zip") && !globalThis.sophiWorkshop) {
      const link = document.createElement("a");
      link.href=url;
      link.download="servo-workshop.zip";
      link.click();
      return;
    }
    const response=await fetch(url);
    if (!response.ok) throw Error("HTTP " + response.status);
    saveFile(url.split("/").at(-1),await response.blob(),"application/zip");
  } catch {
    window.alert("下载失败，请打开完整的本地工作台后重试。");
  }
}

