import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {ArrowsClockwise} from '@phosphor-icons/react';
import {useLanguage} from './i18n.jsx';
import {modelAssetUrl, saveFile} from './project.mjs';
import {cadAttachments, cadDefaults, cadModelName, cadParameters, cadStepFilename, hasCadPreviewChange, resizeCadStudCount, restoreCadValues, validateCadValues, withAttachments} from './makerCad.mjs';
import {browserCadRequest} from './browserCad.mjs';
import {cadTemplate} from './cadMeshCache.mjs';

const storageKey = 'servo-car-studio-makerfair-v1';
const api = '/api/cad';
const loopback = ['127.0.0.1', 'localhost'].includes(location.hostname);

function readCadValues() {
  try { return restoreCadValues(JSON.parse(localStorage.getItem(storageKey))); }
  catch { return cadDefaults; }
}

function sameValues(left, right) {
  return cadParameters.every(({name}) => left[name] === right[name]);
}

const errors = {
  "CAD_BROWSER_UNAVAILABLE": "无法启动浏览器 CAD 引擎。请使用更新的浏览器。",
  "CAD_OFFLINE": "本地 CAD 引擎不可用。",
  "CAD_BUSY": "本地 CAD 引擎正在处理另一个模型。",
  "CAD_TIMEOUT": "生成 CAD 文件超时。",
  "CAD_EXPORT_FAILED": "本地 CAD 导出失败。",
  "CAD_PARAMETERS": "请为每个参数输入有效数值。",
  "CAD_WHEEL_WALL": "车轮外径至少应比内径大 4 mm。",
  "CAD_STUD_SPACE": "顶板尺寸不足以容纳当前 8 mm 凸点阵列。",
  "CAD_SHAPE_INVALID": "这些值使其中一个部件无法生成完整实体。",
  "CAD_PARAMETER_LIMIT": "CAD 参数输入过长。",
  "CAD_RESULT_EXPIRED": "STEP 文件已过期。请重新生成模型后再下载。"
};

function remember(values) {
  try { localStorage.setItem(storageKey, JSON.stringify(values)); }
  catch { /* The CAD editor still works without storage. */ }
}

async function requestModel(values, source) {
  const response = await fetch(api, {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(values),
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error), {detail: data.detail});
  return {...data, nativeCad: true, source};
}

function requestStep(model) {
  return fetch(model.stepUrl ?? modelAssetUrl(model.step, model.source.sha256));
}

async function saveBrowserStep(values, mounted) {
  const attachmentFiles = mounted.map(({id, step, sha256}) => ({id, url: modelAssetUrl(step, sha256)}));
  const bytes = await browserCadRequest('download', values, {attachmentFiles});
  saveFile(cadStepFilename, bytes, 'model/step');
}


export function useMakerCad(spoilerMounted, phoneMountMounted) {
  const [stock, setStock] = useState(null);
  const [result, setResult] = useState(null);
  const [inputs, setInputs] = useState(readCadValues);
  const [operation, setOperation] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [failure, setFailure] = useState(null);
  const [engine, setEngine] = useState(loopback ? 'checking' : 'browser');
  const localCad = engine === 'station';
  const online = engine !== 'checking';
  const latestInputs = useRef(inputs);
  const running = useRef(false);
  const recentModels = useRef(new Map());
  const browserPreview = useRef(null);
  useEffect(() => () => browserPreview.current?.abort(), []);

  useEffect(() => {
    const controller = new AbortController();
    fetch(modelAssetUrl(cadModelName + '.json'), {signal: controller.signal, cache: 'no-cache'}).then(response => {
      if (!response.ok) throw new Error('无法加载 SophiAtom CAD 模型。');
      return response.json();
    }).then(model => {
      if (controller.signal.aborted) return;
      // Start network transfer before React mounts the first WebGL context.
      void cadTemplate(model);
      setStock(model);
    }).catch(cause => {
      if (!controller.signal.aborted) setLoadError({message: cause.message});
    });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!loopback) return;
    const controller = new AbortController();
    const update = () => fetch(api + '/status', {signal: controller.signal})
      .then(response => response.ok ? response.json() : null)
      .then(status => {if (!controller.signal.aborted) setEngine(status?.online ? 'station' : 'browser');})
      .catch(() => {if (!controller.signal.aborted) setEngine('browser');});
    update();
    const timer = setInterval(update, 4000);
    return () => {clearInterval(timer); controller.abort();};
  }, []);

  const validation = useMemo(() => {
    try { return {values: validateCadValues(inputs)}; }
    catch (cause) {
      const parameter = cadParameters.find(({label}) => label === cause.message);
      if (parameter) {
        const {label, min, max, unit} = parameter;
        return {error: {message: "{0}必须在 {1} 到 {2}{3} 之间。", values: [label, min, max, unit ? " " + unit : ""]}};
      }
      return {error: {message: errors[cause.message] ?? cause.message}};
    }
  }, [inputs]);
  const {values} = validation;
  const model = result ?? stock;
  const attachments = useMemo(() => cadAttachments.filter(({id}) => stock?.[id])
    .map(attachment => ({...stock[attachment.id], ...attachment})), [stock]);
  const mounted = useMemo(() => {
    const selected = {spoiler: spoilerMounted, phoneMount: phoneMountMounted};
    return attachments.filter(({id}) => selected[id]);
  }, [attachments, spoilerMounted, phoneMountMounted]);
  const previewModel = useMemo(() => withAttachments(model, mounted), [model, mounted]);
  const mountedForDownload = useRef(mounted);
  useEffect(() => { mountedForDownload.current = mounted; }, [mounted]);
  const activeValues = model?.values ?? cadDefaults;
  const dirty = !sameValues(inputs, activeValues);
  const currentFailure = failure?.inputs === inputs ? failure : null;
  const waitingForEngine = currentFailure?.code === "CAD_BUSY";
  const pendingPreview = Boolean(stock && values && online && dirty && (!currentFailure || waitingForEngine));
  const previewValues = pendingPreview && hasCadPreviewChange(activeValues, values) ? values : null;

  function replaceInputs(next) {
    if (!sameValues(next, latestInputs.current)) browserPreview.current?.abort();
    latestInputs.current = next;
    setInputs(next);
    setFailure(null);
    if (sameValues(next, cadDefaults)) {
      setResult(null);
      remember(next);
    }
  }
  function edit(name, value) {
    const next = {...latestInputs.current, [name]: value === '' ? '' : Number(value)};
    replaceInputs(resizeCadStudCount(next, name));
  }
  function restore() {
    replaceInputs(cadDefaults);
  }
  function load(savedValues) {
    if (savedValues) {
      replaceInputs(restoreCadValues(savedValues));
    }
  }

  const build = useCallback(async (download = false) => {
    if (!stock || !values || running.current) return;
    const mounted = download ? mountedForDownload.current : [];
    running.current = true;
    setFailure(null);
    setOperation(download ? 'download' : 'preview');
    try {
      const matches = model && sameValues(model.values, values);
      let generated = model;
      if (!matches) {
        const cache = recentModels.current;
        const key = JSON.stringify(values);
        if (localCad) generated = await requestModel(values, stock.source);
        else if (cache.has(key)) generated = cache.get(key);
        else {
          // A STEP request already has the full assembly and does not need
          // the browser to mesh a second copy of it first.
          if (download) {
            await saveBrowserStep(values, mounted);
            return;
          }
          browserPreview.current = new AbortController();
          const preview = await browserCadRequest('preview', values, {
            manifest: {parts: stock.parts, wheels: stock.wheels}, signal: browserPreview.current.signal,
          });
          generated = {...stock, ...preview, values, browserCad: true};
          // Reuse precise meshes when undoing a slider edit, without retaining
          // every intermediate setting or expiring local station URLs.
          cache.set(key, generated);
          if (cache.size > 3) cache.delete(cache.keys().next().value);
        }
      }
      if (download) {
        if (generated.browserCad || mounted.length) {
          await saveBrowserStep(values, mounted);
        } else {
          let response = await requestStep(generated);
          if (response.status === 404 && generated.stepUrl) {
            generated = await requestModel(values, stock.source);
            response = await requestStep(generated);
          }
          if (!response.ok) throw new Error('CAD_EXPORT_FAILED');
          saveFile(cadStepFilename, await response.blob(), 'model/step');
        }
      }
      if (sameValues(latestInputs.current, values)) {
        setResult(generated === stock ? null : generated);
        remember(values);
      }
    } catch (cause) {
      if (cause.name !== 'AbortError' && sameValues(latestInputs.current, values)) {
        setFailure({inputs: latestInputs.current, code: cause.message,
          message: errors[cause.message] ?? cause.message, detail: cause.detail});
      }
    } finally {
      browserPreview.current = null;
      running.current = false;
      setOperation(null);
    }
  }, [stock, model, values, localCad]);

  useEffect(() => {
    if (!pendingPreview || operation) return;
    const delay = waitingForEngine ? 2000 : recentModels.current.has(JSON.stringify(values)) ? 0 : 350;
    const timer = setTimeout(() => {void build();}, delay);
    return () => clearTimeout(timer);
  }, [pendingPreview, operation, waitingForEngine, build, values]);

  return {
    model: previewModel, baseModel: model, attachments, inputs, dirty, online, localCad, previewValues,
    previewProgress: pendingPreview ? (operation ? "正在更新 CAD 模型…" : "等待更新 CAD 模型…") : null,
    projectValues: values ?? activeValues,
    error: loadError ?? validation.error ?? currentFailure,
    busy: !!operation, downloading: operation === 'download',
    canDownload: !!stock && !!values && (!dirty || online) && !operation,
    edit, restore, load, download: () => build(true),
  };
}


export function CadPanel({cad}) {
  const {t} = useLanguage();
  return <section className="native-cad-panel">
    <h2>{t('CAD 参数')}</h2>
    <div className="cad-link-state" role="status">{t(cad.localCad ? '本地 CAD 引擎就绪' : '浏览器 CAD')}</div>
    <div>
      {cadParameters.map(({name, label, unit, min, max}) => {
        const title = t(label);
        const value = cad.inputs[name];
        const sliderValue = value === '' ? cad.model?.values[name] ?? cadDefaults[name] : value;
        const edit = event => cad.edit(name, event.target.value);
        return <div className="cad-param" key={name}>
          <label htmlFor={'cad-' + name}>{title}<small>{name}</small></label>
          <div className="cad-field">
            <input type="number" aria-label={t('{0}数值', title)} step={unit ? 'any' : 1} required
              min={min} max={max} value={value} onChange={edit}/>
            {unit && <span>{unit}</span>}
          </div>
          <input className="cad-slider" id={'cad-' + name} type="range" min={min} max={max}
            step={unit ? .1 : 1} value={sliderValue} onChange={edit}
            aria-valuetext={unit ? sliderValue + ' ' + unit : undefined}/>
          <div className="cad-slider-limits" aria-hidden="true"><span>{min}</span><span>{max}</span></div>
        </div>;
      })}
      <div className="cad-actions">
        <button className="button" type="button" disabled={cad.downloading} onClick={cad.restore}><ArrowsClockwise size={16}/>{t('恢复默认')}</button>
      </div>
    </div>

    <CadStatus cad={cad} />
  </section>;
}

export function CadStatus({cad}) {
  const {t} = useLanguage();
  return cad.error ? <div className="error cad-status" role="alert">
      <p>{t(cad.error.message, ...(cad.error.values ?? []).map(value => t(value)))}</p>{cad.error.detail && <p>{cad.error.detail}</p>}
    </div>
    : <p className="hint cad-status" role="status">{t(cad.busy
      ? '正在根据当前参数生成 CAD 几何。'
      : cad.dirty ? (cad.online ? '预览会在停止编辑后自动更新。' : '本地 CAD 引擎可用后会自动更新预览。')
      : '预览与已应用的 CAD 参数一致。')}</p>;
}

