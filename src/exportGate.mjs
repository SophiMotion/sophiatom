// Classroom UI lock. Files distributed with a static site remain public assets.
let ask;
export function setExportPrompt(handler) { ask = handler; }
export function allowExport() { return ask?.() ?? Promise.resolve(false); }
export async function validExportCode(code) {
  if (!code) return false;
  const bytes = new TextEncoder().encode('SophiAtom/export/' + code);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2,'0')).join('') ===
    '023da0563ef6b904b299da0fe5ebaf4b3b8c5328640a0c09d570d2f966fdf17e';
}
