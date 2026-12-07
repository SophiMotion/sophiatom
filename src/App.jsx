import {useLanguage, LanguageSelect} from './i18n.jsx';
import {CadPanel, CadStatus, useMakerCad} from './MakerCad.jsx';
import {cadModelName} from './makerCad.mjs';
import {useEffect, useMemo, useRef, useState} from 'react';
import {ArrowDown, ArrowSquareOut, ArrowsClockwise, BoxArrowDown, CaretDown, CaretRight, Code, Cube, DownloadSimple, Eye, EyeSlash, GridFour, MagnifyingGlass, PaintBrush, Stack, UploadSimple, X} from '@phosphor-icons/react';
import Motion from './Motion.jsx';
import AssemblyGuide from './AssemblyGuide.jsx';
import AppearancePanel from './AppearancePanel.jsx';
import PaintControl from './PaintControl.jsx';
import Vehicle from './Vehicle.jsx';
import {DiyLibrary, DiyInspector, useDiy} from './Diy.jsx';
import {DEFAULT_PLAN, defaultHardware, generateFirmware, planText, validateHardware, validatePlan} from './control.mjs';
import {base, bodyColors, getValues, normalizeAppearance, readDraft, routes, saveFile, storeDraft, tireColors} from './project.mjs';
import {bodyParameters, DEFAULT_BODY_COLOR, DEFAULT_TIRE_COLOR, shellTravelFor} from './customizeBody.mjs';
import {createRoofGrid} from './roofGrid.mjs';
import {initialRemoteSource, normalizeRemoteSource, writeC6Project} from './C6Remote.jsx';
import {readStationTransfer, STATION_HASH} from './stationClient.mjs';

const draft = readDraft();
const transfer = readStationTransfer(location.origin, location.hash);
const initialPlan = () => { try { return validatePlan(transfer?.plan ?? draft.plan); } catch { return DEFAULT_PLAN; } };
const initialHardware = () => { try { return validateHardware(transfer?.hardware ?? draft.hardware); } catch { return defaultHardware(); } };
const currentRoute = () => {
  const path = location.hash.slice(1).split('?')[0];
  return routes.includes(path) ? path : 'structure';
};
const views = [
  ['iso', 'Isometric', '等轴视图'],
  ['top', 'Top', '顶视图'],
  ['front', 'Front', '正视图'],
  ['right', 'Right', '右视图'],
];
const sections = [['structure', Cube, '结构参数'], ['assembly', Stack, '装配'], ['appearance', PaintBrush, '外观'], ['motion', Code, '运动与代码'], ['export', BoxArrowDown, '项目导出']];
const groupNames = {drive: '车轮与舵机', structure: '底盘与上装', power: '电池与供电', electronics: '电路板', accessories: '附件'};
const roofGridFor = (values, enabled) => {
  const {lengthTravel, widthTravel} = shellTravelFor(values);
  return createRoofGrid(lengthTravel * 1000, widthTravel * 1000, enabled);
};

export default function App() {
  const {language, t} = useLanguage();
  const [route, setRoute] = useState(currentRoute);
  const original = route === 'original';
  const [manifest, setManifest] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [values, setValues] = useState(() => {
    const saved = migrateValues(draft);
    return {...saved, ...getValues(null, saved)};
  });
  const [appearance, setAppearance] = useState(() => normalizeAppearance(draft.appearance));
  const cad = useMakerCad(appearance.spoiler);
  const [structurePane, setStructurePane] = useState('parameters');
  const [nativePane, setNativePane] = useState('parameters');
  const [cadRoof, setCadRoof] = useState(null);
  const [remoteSource, setRemoteSource] = useState(() => normalizeRemoteSource(draft.remoteSource) ?? initialRemoteSource);
  const [plan, setPlan] = useState(initialPlan);
  const [hardware, setHardware] = useState(initialHardware);
  const [selected, setSelected] = useState(null);
  const [hidden, setHidden] = useState([]);
  const [exploded, setExploded] = useState(0);
  const [grid, setGrid] = useState(true);
  const [view, setView] = useState('iso');
  const [ready, setReady] = useState(0);
  const [renderedLength, setRenderedLength] = useState(null);
  const [notice, setNotice] = useState('');
  const [packing, setPacking] = useState(false);
  const viewer = useRef(null);
  const importer = useRef(null);
  const pane = original ? structurePane : nativePane;
  const setPane = original ? setStructurePane : setNativePane;
  const building = (original || route === 'structure') && pane === 'diy';
  const activeManifest = original ? manifest : cad.model;
  const {bodyLength, bodyWidth, wheelDiameter} = values;
  const studGrid = useMemo(() => roofGridFor({bodyLength, bodyWidth, wheelDiameter}, appearance.expandStuds),
    [bodyLength, bodyWidth, wheelDiameter, appearance.expandStuds]);
  const originalDiy = useDiy(draft.pieces, original && building, appearance.mosaico, viewer, studGrid);
  const nativeDiy = useDiy(draft.makerPieces, !original && building, false, viewer,
    cadRoof?.manifest === cad.model ? cadRoof?.grid ?? null : null);
  const diy = original ? originalDiy : nativeDiy;
  const changeMosaico = (enabled) => {
    if (enabled && !originalDiy.canAddMosaico) { setNotice('请先移开 Mosaico 安装区的组件。'); return; }
    setAppearance(current => ({...current, mosaico: enabled}));
  };
  useEffect(() => {
    if (transfer) history.replaceState(history.state, '', STATION_HASH);
  }, []);
  function changeRoof(nextValues, expandStuds) {
    if (!originalDiy.canUseGrid(roofGridFor(nextValues, expandStuds))) {
      setNotice('请先在「自由拼搭」移开依赖扩展凸点的组件。');
      return false;
    }
    setValues(nextValues);
    if (expandStuds !== appearance.expandStuds) setAppearance(current => ({...current, expandStuds}));
    return true;
  }
  function changeParameter(id, value) {
    const next = {...values, [id]: value};
    if (id === 'coverLift') {setValues(next); return true;}
    return changeRoof(next, appearance.expandStuds);
  }
  function resetStructure() {
    if (!changeRoof(getValues(manifest), true)) return;
    setAppearance(current => ({...current, bodyColor: null, tireColor: null}));
    setHidden([]); setExploded(0); selectView('iso');
  }

  useEffect(() => {
    const controller = new AbortController();
    fetch(base + 'model/manifest.json', {signal: controller.signal}).then(response => {
      if (!response.ok) throw new Error('装配清单加载失败');
      return response.json();
    }).then(data => {
      if (!Array.isArray(data.parts) || typeof data.glb !== 'string') throw new Error('装配清单格式不完整');
      setManifest(data); setValues(previous => getValues(data, previous));
    }).catch(cause => { if (cause.name !== 'AbortError') setLoadError(cause.message); });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const update = () => {setRoute(currentRoute()); setView('iso'); setReady(0);};
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  const {savedPieces: legacyPieces} = originalDiy;
  const {savedPieces: makerPieces} = nativeDiy;
  useEffect(() => {
    if (manifest) storeDraft({version: 2, values, plan, hardware, appearance, pieces: legacyPieces, makerPieces, remoteSource});
  }, [manifest, values, plan, hardware, appearance, legacyPieces, makerPieces, remoteSource]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 5500);
    return () => clearTimeout(timer);
  }, [notice]);

  function project() {
    return {version: 2, source: manifest?.source ?? null, values: getValues(manifest, values), makerCad: cad.projectValues, plan, hardware, appearance, pieces: legacyPieces, makerPieces, remoteSource};
  }
  async function importFile(file) {
    if (!file || !manifest) return;
    try {
      const data = JSON.parse(await file.text());
      if (![1, 2].includes(data?.version) || data.source?.sha256 !== manifest.source?.sha256) throw new Error('项目版本或装配来源不匹配。');
      const nextPlan = validatePlan(data.plan);
      const nextHardware = validateHardware(data.hardware);
      const nextValues = getValues(manifest, migrateValues(data));
      cad.load(data.makerCad);
      const nextAppearance = normalizeAppearance(data.appearance);
      originalDiy.restore(data.pieces, nextAppearance.mosaico, roofGridFor(nextValues, nextAppearance.expandStuds));
      nativeDiy.restore(data.makerPieces, false, null);
      setAppearance(nextAppearance);
      setRemoteSource(normalizeRemoteSource(data.remoteSource) ?? initialRemoteSource);
      setValues(nextValues); setPlan(nextPlan); setHardware(nextHardware); setNotice('项目已载入。');
      if (route === 'motion') location.hash = 'structure';
    } catch (cause) { setNotice(cause.message); }
  }
  function saveProject() { saveFile('ServoCar-project.json', JSON.stringify(project(), null, 2), 'application/json'); }
  async function exportBundle() {
    if (packing || !manifest) return;
    setPacking(true);
    try {
      const {default: JSZip} = await import('jszip');
      const zip = new JSZip();
      zip.file('ServoCar-project.json', JSON.stringify(project(), null, 2));
      zip.file('motion.txt', planText(plan));
      await writeC6Project(zip.folder('esp32c6-sg90-web'), remoteSource);
      try { zip.file('ServoCar/ServoCar.ino', generateFirmware(plan, hardware)); }
      catch (cause) { zip.file('firmware-status.txt', cause.message); }
      if (ready && viewer.current) {
        zip.file('ServoCar-preview.glb', await viewer.current.exportMesh());
        zip.file('ServoCar-Fusion-mm.stl', await viewer.current.exportStl());
      }
      zip.file('README.txt', t('Sophi atom 项目。GLB 保留当前预览的外观。STL 可在 Fusion 中通过插入网格按毫米导入。Arduino 与 ESP-IDF 是不同的控制工程。项目 JSON 可在工作台重新载入。'));
      saveFile('ServoCar-workspace.zip', await zip.generateAsync({type: 'blob', compression: 'DEFLATE'}));
      setNotice('项目包已生成。');
    } catch (cause) { setNotice('导出失败：' + cause.message); }
    finally { setPacking(false); }
  }

  function model(motion = null, assemblyFrame = null) {
    if (!activeManifest) {
      return <div className="loading">{t((original ? loadError : cad.error?.message) || '正在读取舵机小车装配…')}</div>;
    }
    const paintPreview = route === 'appearance';
    const selectable = !assemblyFrame && !paintPreview;
    const showAll = building || motion || !selectable || route === 'export';
    return <Vehicle ref={viewer} manifest={activeManifest} cadProgress={original ? null : cad.previewProgress}
      viewPreset={view}
      values={values} appearance={appearance} studGrid={diy.grid} pieces={diy.pieces}
      diy={building ? diy.scene : null} selected={selectable && !building ? selected : null}
      hidden={showAll ? [] : hidden} exploded={(original || route === 'structure') && !building ? exploded : 0}
      grid={grid} motion={motion} assemblyFrame={assemblyFrame} onSelect={selectable ? setSelected : undefined}
      onReady={setReady} onLengthRendered={route === 'structure' ? setRenderedLength : undefined}
      onCadRoof={(manifest, grid) => setCadRoof(previous => previous?.manifest === manifest ? previous : {manifest, grid})}/>;
  }
  const sourceName = activeManifest?.source?.name ?? (original ? '舵机小车.f3z' : cadModelName);
  const activePart = activeManifest?.parts.find(item => item.id === selected);
  useEffect(() => {setHidden([]); setSelected(null); setReady(0);}, [activeManifest]);
  const selectView = (id) => {setView(id); viewer.current?.view(id);};
  const panelTabs = <nav className="local-tabs structure-tabs" aria-label={t("结构工作区")}>{[['parameters', '结构参数'], ['diy', '自由拼搭']].map(([id, title]) => <button key={id} className={pane === id ? 'active' : ''} aria-pressed={pane === id} onClick={() => setPane(id)}>{t(title)}</button>)}</nav>;
  const mosaicoToggle = <label className="mosaico-toggle"><span><b>{t("加装 Mosaico")}</b><small>{t("随三维装配导出")}</small></span><input type="checkbox" role="switch" checked={appearance.mosaico} onChange={event => changeMosaico(event.target.checked)}/></label>;
  const studToggle = <label className="mosaico-toggle"><span><b>{t("随车身扩展凸点")}</b><small>{appearance.expandStuds ? studGrid.extraStuds.length ? t("已新增 {0} 个 · 间距 8 mm", studGrid.extraStuds.length) : t("拉长或加宽车身后自动增加") : t("当前显示原车凸点")}</small></span><input type="checkbox" role="switch" checked={appearance.expandStuds} onChange={event => changeRoof(values, event.target.checked)}/></label>;
  return <div className={'app route-' + (original ? 'structure' : route)}>
    <header className="topbar">
      <a href="#structure" className="brand"><img alt="" src={base + 'brand/icon.svg'}/>Sophi atom</a>
      <nav className="navigation" aria-label={t("工作台")}>{sections.map(([id, Icon, title]) => <a href={'#' + id} key={id} aria-current={(original ? 'structure' : route) === id ? 'page' : undefined}><Icon size={19}/>{t(title)}</a>)}</nav>
      <button className="button top-save" onClick={saveProject} disabled={!manifest}><DownloadSimple />{t("保存项目")}</button>
      <LanguageSelect />
    </header>

    {(route === 'structure' || original) && <main className="structure-layout">
      {building ? <DiyLibrary diy={diy}/> : <PartTree manifest={activeManifest} selected={selected} setSelected={setSelected} hidden={hidden} setHidden={setHidden}/>}
      <section className="scene-panel" aria-label={building ? t("自由拼搭三维区域") : t("装配预览")} {...(building ? diy.dropHandlers : {})}>
        <div className="scene-head"><div><h1>{building ? t("自由拼搭") : original ? t("舵机小车") : sourceName}</h1>{original && <div className="scene-source">{building ? t("原车凸点底架") : t(sourceName)}</div>}
          {!original && ready > 0 && renderedLength != null && <div className="scene-source" aria-live="polite">
            {t("预览底座长度 {0} mm", renderedLength)}
          </div>}</div>
          <div className="view-tools"><div className="segmented">{views.map(([id, label, chinese]) => (
            <button type="button" className={view === id ? 'active' : ''} key={id} aria-pressed={view === id}
              title={language === 'zh-CN' ? chinese : undefined} onClick={() => selectView(id)}>
              <span lang="en" translate="no">{label}</span>
            </button>
          ))}</div><button className={'button icon ' + (grid ? 'active' : '')} aria-label={t("显示网格")} aria-pressed={grid} onClick={() => setGrid(!grid)}><GridFour /></button></div>
        </div>
        {model()}
        <div className="scene-foot">{building ? <span aria-live="polite">{diy.message ? t(diy.message) : t("拖入组件，或先选组件再点击凸点")}</span> : <label><Stack size={17}/>{t("爆炸视图")}<input type="range" aria-label={t("爆炸程度")} min="0" max="1" step=".01" value={exploded} onChange={event => setExploded(Number(event.target.value))}/></label>}<span>{building ? t("{0} 个拼搭件", diy.pieces.length) : ready ? t("{0} 个零件", ready) : t("装配预览")} <i/>{" " + t("毫米")}</span></div>
        {!building && activePart && <div className="selected-part"><Cube size={16}/><b>{t(activePart.name)}</b><button className="button icon" aria-label={t("取消选中")} onClick={() => setSelected(null)}><X size={15}/></button></div>}
      </section>
      <aside className="inspector">{original ? <><div className="rail-heading">{panelTabs}{!building && <button className="button icon" aria-label={t("恢复结构默认值")} title={t("恢复默认")} disabled={!manifest} onClick={resetStructure}><ArrowsClockwise /></button>}</div>
        <div className="inspector-body">
          {building ? <><DiyInspector diy={diy}/>{studToggle}{mosaicoToggle}</> : <>
          <PaintControl title={t("车身颜色")} label={t("车身")} colors={bodyColors} value={appearance.bodyColor} fallback={DEFAULT_BODY_COLOR} setValue={bodyColor => setAppearance(current => ({...current, bodyColor}))}/>
          <h3>{t("车身与车轮")}</h3>
          {[...bodyParameters, ...(manifest?.adjustments ?? []).filter(item => item.kind !== 'radial')].map(item => <Parameter key={item.id} item={item} value={values[item.id] ?? item.default} setValue={value => changeParameter(item.id, value)}/>)}
          {studToggle}
          <PaintControl title={t("轮胎颜色")} label={t("轮胎")} colors={tireColors} value={appearance.tireColor} fallback={DEFAULT_TIRE_COLOR} setValue={tireColor => setAppearance(current => ({...current, tireColor}))}/>
          {mosaicoToggle}
          {!!manifest?.parameters?.length && <details open className="native-parameters"><summary>{t("Fusion 原始参数")}</summary><dl>{manifest.parameters.map((p, i) => <div key={p.id ?? i}><dt title={p.name}>{t(p.label ?? p.name)}</dt><dd title={p.expression}>{p.expression ?? `${p.value} ${p.unit ?? ''}`}</dd></div>)}</dl></details>}
          {activePart && <div className="part-detail"><h3>{t(activePart.name)}</h3><p className="hint">{activePart.path}</p>{activePart.min && activePart.max && <p className="mono">{activePart.max.map((x, i) => (x - activePart.min[i]).toFixed(1)).join(' × ')} mm</p>}</div>}
          <a className="cad-legacy" href="#structure">{t("返回 SophiAtom")}</a><a className="primary rail-cta" href="#motion"><Code size={17}/>{t("进入运动与代码") + " "}<CaretRight size={14}/></a></>}
        </div></> : <><div className="rail-heading">{panelTabs}</div>
          <div className="inspector-body">{building ? <DiyInspector diy={diy}/> : <CadPanel cad={cad}/>}</div></>}
      </aside>
    </main>}

    {route === 'assembly' && <main><AssemblyGuide manifest={activeManifest} ready={ready > 0} scene={model}/></main>}

    {route === 'appearance' && <AppearancePanel scene={model} colors={appearance.makerColors}
      spoiler={cad.spoiler} spoilerMounted={appearance.spoiler}
      setSpoiler={spoiler => setAppearance(current => ({...current, spoiler}))}
      setColor={(id, color) => setAppearance(current => ({...current, makerColors: {...current.makerColors, [id]: color}}))}/>}

    {route === 'motion' && <main><Motion plan={plan} setPlan={setPlan} hardware={hardware} setHardware={setHardware} scene={model} remoteSource={remoteSource} setRemoteSource={setRemoteSource} nativeCad/></main>}

    {route === 'export' && <main className="export-layout"><section className="export-copy">
      <h1>{t("导出项目")}</h1><p>{t("保存结构参数、动作程序和控制代码，便于继续编辑或在另一台电脑恢复。")}</p>
      <div className="export-options">
        <ExportOption icon={Cube} title={t("STEP 实体装配")} detail={t("根据当前参数生成 STEP 实体装配。")} action={t(cad.busy ? "正在生成 CAD…" : "下载 STEP")} disabled={!cad.canDownload} run={cad.download}/>
        <ExportOption icon={BoxArrowDown} title={t("完整项目包")} detail={t("参数 JSON、三维装配、动作代码、Arduino 源码和 ESP-IDF 热点控制工程")} action={packing ? t("正在打包…") : t("下载 ZIP")} disabled={!ready || packing} run={exportBundle}/>
        <ExportOption icon={Cube} title={t("当前三维装配")} detail={t("GLB 格式，保留当前装配参数，用于三维查看与交换")} action={t("下载 GLB")} disabled={!ready} run={async () => {try {saveFile('ServoCar-preview.glb', await viewer.current.exportMesh(), 'model/gltf-binary');} catch (cause) {setNotice(cause.message);}}}/>
        <ExportOption icon={Cube} title={t("Fusion 装配网格")} detail={t("STL 格式，在 Fusion 中使用「插入网格」并选择毫米")} action={t("下载 STL")} disabled={!ready} run={async () => {try {saveFile('ServoCar-Fusion-mm.stl', await viewer.current.exportStl());} catch (cause) {setNotice(cause.message);}}}/>
        <ExportOption icon={DownloadSimple} title={t("项目参数")} detail={t("JSON 格式，包含装配配置、动作和板卡设置")} action={t("保存 JSON")} disabled={!manifest} run={saveProject}/>
        <ExportOption icon={UploadSimple} title={t("载入已有项目")} detail={t("使用此工作台导出的同一车型参数文件")} action={t("导入 JSON")} disabled={!manifest} run={() => importer.current.click()}/>
      </div>
      <CadStatus cad={cad}/>
      <p className="hint">{t("GLB 是装配网格。需要修改原生设计特征时，请打开你的 Fusion 归档。")}</p>
    </section><section className="export-scene" aria-label={t("待导出的三维装配")}>{model()}</section></main>}

    <footer className="footer"><span>{activeManifest?.source?.revision ? t("Fusion 装配 · rev {0}", activeManifest.source.revision) : t(sourceName)}</span><div><a href="https://sophimotion.github.io/AE/#foldbot" target="_blank" rel="noreferrer">{t("FoldBot 参考") + " "}<ArrowSquareOut/></a><a href="https://sophimotion.github.io/AE/?project=public-sophicore-wave" target="_blank" rel="noreferrer">Sophicore Wave <ArrowSquareOut/></a></div></footer>
    <input hidden ref={importer} type="file" accept="application/json,.json" onChange={event => {importFile(event.target.files?.[0]); event.target.value = '';}}/>
    {notice && <div className="toast" role="status"><span>{notice.startsWith('导出失败：') ? t('导出失败：') + t(notice.slice('导出失败：'.length)) : t(notice)}</span><button className="button icon" aria-label={t("关闭消息")} onClick={() => setNotice('')}><X/></button></div>}
  </div>;
}

function migrateValues(draft) {
  const values = draft.values ?? {};
  const diameter = values.wheelDiameter;
  return draft.version === 1 && typeof diameter === 'number' ? {...values, wheelDiameter: diameter + 1} : values;
}

function PartTree({manifest, selected, setSelected, hidden, setHidden}) {
  const {t} = useLanguage();
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState([]);
  const groups = useMemo(() => {
    const map = new Map();
    for (const p of manifest?.parts ?? []) {
      const key = groupNames[p.group] ?? p.group ?? '装配部件';
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(p);
    }
    return [...map];
  }, [manifest]);
  function toggle(id) {setHidden(hidden.includes(id) ? hidden.filter(item => item !== id) : [...hidden, id]);}
  return <aside className="part-tree"><div className="rail-heading"><h2>{t("装配零件")}</h2><span className="number mono">{manifest?.parts.length ?? '—'}</span></div><label className="search"><MagnifyingGlass size={16}/><input aria-label={t("搜索零件")} placeholder={t("搜索零件")} value={query} onChange={event => setQuery(event.target.value)}/></label>
    <div className="tree-list">{groups.map(([group, parts]) => {
      const visible = parts.filter(item => [t(item.name), item.name, item.path].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
      if (!visible.length) return null;
      const groupedByDefault = group === t("电路板");
      const expanded = !!query || (groupedByDefault ? collapsed.includes(group) : !collapsed.includes(group));
      return <section key={group}><button className="group-label" aria-expanded={expanded} onClick={() => setCollapsed(collapsed.includes(group) ? collapsed.filter(item => item !== group) : [...collapsed, group])}>{expanded ? <CaretDown/> : <CaretRight/>}<b>{t(group)}</b><small>{visible.length}</small></button>
        {expanded && visible.map(item => <div key={item.id} className={'tree-row ' + (selected === item.id ? 'selected' : '')}>
          <button title={item.path ?? item.name} onClick={() => setSelected(item.id)}><Cube size={15}/><span>{t(item.name)}</span></button><button aria-label={t("{0} {1}", t(hidden.includes(item.id) ? "显示" : "隐藏"), t(item.name))} onClick={() => toggle(item.id)}>{hidden.includes(item.id) ? <EyeSlash size={15}/> : <Eye size={15}/>}</button>
        </div>)}</section>;
    })}</div>
  </aside>;
}

function Parameter({item, value, setValue}) {
  const {t} = useLanguage();
  const [entry, setEntry] = useState(String(value));
  useEffect(() => setEntry(String(value)), [value]);
  const step = item.step ?? 1;
  function commit(next) {
    const clamped = Math.max(item.min, Math.min(item.max, next));
    const snapped = Math.round((clamped - item.min) / step) * step + item.min;
    const normalized = Math.max(item.min, Math.min(item.max, +snapped.toFixed(6)));
    setEntry(String(setValue(normalized) === false ? value : normalized));
  }
  return <div className="param"><div className="param-line"><label htmlFor={'param-' + item.id}>{t(item.label ?? item.id)}</label><div><input id={'param-' + item.id} type="number" min={item.min} max={item.max} step={step} value={entry} onChange={event => setEntry(event.target.value)} onBlur={() => entry.trim() && Number.isFinite(+entry) ? commit(+entry) : setEntry(String(value))} onKeyDown={event => {if (event.key === 'Enter') event.currentTarget.blur();}}/><span>{item.unit ?? 'mm'}</span></div></div>
    <input type="range" aria-label={t("{0}滑杆", t(item.label ?? item.id))} min={item.min} max={item.max} step={step} value={value} onChange={event => commit(Number(event.target.value))}/><div className="range-label mono"><span>{item.min}</span><span>{item.max}</span></div>{item.note && <p className="hint">{t(item.note)}</p>}
  </div>;
}

function ExportOption({icon: Icon, title, detail, action, disabled, run}) {
  return <div className="export-row"><span className="file-icon"><Icon size={22}/></span><div><b>{title}</b><p>{detail}</p></div><button className="button" disabled={disabled} onClick={run}><ArrowDown size={14}/>{action}</button></div>;
}
