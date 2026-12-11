import {useLanguage, LanguageSelect} from './i18n.jsx';
import {CadPanel, CadStatus, useMakerCad} from './MakerCad.jsx';
import {cadModelName} from './makerCad.mjs';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {ArrowDown, ArrowSquareOut, BoxArrowDown, CaretDown, CaretRight, Code, Cube, DownloadSimple, Eye, EyeSlash, GridFour, MagnifyingGlass, PaintBrush, Stack, UploadSimple, X} from '@phosphor-icons/react';
import Motion from './Motion.jsx';
import AssemblyGuide from './AssemblyGuide.jsx';
import AppearancePanel from './AppearancePanel.jsx';
import Vehicle from './Vehicle.jsx';
import {DiyLibrary, DiyInspector, useDiy} from './Diy.jsx';
import {DEFAULT_PLAN, defaultHardware, generateFirmware, planText, validateHardware, validatePlan} from './control.mjs';
import {base, normalizeAppearance, readDraft, routes, saveFile, storeDraft} from './project.mjs';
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
  ['iso', '等轴'],
  ['top', '顶视'],
  ['front', '正视'],
  ['right', '右视'],
];
const sections = [['structure', Cube, '结构参数'], ['assembly', Stack, '装配'], ['appearance', PaintBrush, '外观'], ['motion', Code, '运动与代码'], ['export', BoxArrowDown, '项目导出']];
const groupNames = {drive: '车轮与舵机', structure: '底盘与上装', power: '电池与供电', electronics: '电路板', accessories: '附件'};
const previousProjectSources = new Set([
  '43a206b9bf47b48b9a1699db6a4905c0ebae6319b648b9ba3a1bc6f46325745d',
  '972b9601a21f6e192449f10eb3a4c5f9daa7b0a8ecefe9af54ed6c0bc564fa0c',
  '3bfb63be04e80d6e18239c2e7a08f9fcc1a7b4863ec2e9efb2a50646b497f14c',
]);
const previousProjectFields = project => ({
  values: project.values ?? {},
  pieces: Array.isArray(project.pieces) ? project.pieces : [],
});

export default function App() {
  const {t} = useLanguage();
  const [route, setRoute] = useState(currentRoute);
  const [flashing, setFlashing] = useState(false);
  const flashLock = useRef(false);
  const lockedHash = useRef('');
  const onFlashBusyChange = useCallback(value => {flashLock.current = value;if(value)lockedHash.current=location.hash;setFlashing(value);}, []);
  const [previousDesign, setPreviousDesign] = useState(() => previousProjectFields(draft));
  const [appearance, setAppearance] = useState(() => normalizeAppearance(draft.appearance));
  const cad = useMakerCad(appearance.spoiler, appearance.phoneMount);
  const [pane, setPane] = useState('parameters');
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
  const building = route === 'structure' && pane === 'diy';
  const cadPreview = route !== 'export' && !building ? cad.previewValues : null;
  const activeManifest = cad.model;
  const diy = useDiy(draft.makerPieces, building, false, viewer,
    cadRoof?.manifest === cad.model ? cadRoof?.grid ?? null : null);
  useEffect(() => {
    if (transfer) history.replaceState(history.state, '', STATION_HASH);
    else if (location.hash.split('?')[0] === '#original') history.replaceState(history.state, '', '#structure');
  }, []);
  useEffect(() => {
    const update = () => {
      if (location.hash.split('?')[0] === '#original') history.replaceState(history.state, '', '#structure');
      const next = currentRoute();
      if (next === route) return;
      if (flashLock.current) {history.replaceState(history.state, '', lockedHash.current || '#motion');return;}
      setRoute(next); setView('iso'); setReady(0);
    };
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, [route]);
  const {savedPieces: makerPieces} = diy;
  useEffect(() => {
    storeDraft({version: 2, ...previousDesign, plan, hardware, appearance, makerPieces, remoteSource});
  }, [previousDesign, plan, hardware, appearance, makerPieces, remoteSource]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 5500);
    return () => clearTimeout(timer);
  }, [notice]);

  function project() {
    return {version: 2, source: activeManifest?.source ?? null, ...previousDesign, makerCad: cad.projectValues, plan, hardware, appearance, makerPieces, remoteSource};
  }
  async function importFile(file) {
    if (!file || !activeManifest) return;
    try {
      const data = JSON.parse(await file.text());
      const sourceHash = data?.source?.sha256;
      const sourceMatches = activeManifest.source.sha256 === sourceHash || previousProjectSources.has(sourceHash);
      if (![1, 2].includes(data?.version) || !sourceMatches) throw new Error('项目版本或装配来源不匹配。');
      const nextPlan = validatePlan(data.plan);
      const nextHardware = validateHardware(data.hardware);
      cad.load(data.makerCad);
      const nextAppearance = normalizeAppearance(data.appearance);
      setPreviousDesign(previousProjectFields(data));
      diy.restore(data.makerPieces, false, null);
      setAppearance(nextAppearance);
      setRemoteSource(normalizeRemoteSource(data.remoteSource) ?? initialRemoteSource);
      setPlan(nextPlan); setHardware(nextHardware); setNotice('项目已载入。');
      if (route === 'motion') location.hash = 'structure';
    } catch (cause) { setNotice(cause.message); }
  }
  function saveProject() { saveFile('ServoCar-project.json', JSON.stringify(project(), null, 2), 'application/json'); }
  async function exportBundle() {
    if (packing || !activeManifest || cad.dirty) return;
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
      return <div className="loading">{t(cad.error?.message || '正在读取舵机小车装配…')}</div>;
    }
    const paintPreview = route === 'appearance';
    const selectable = !assemblyFrame && !paintPreview;
    const showAll = building || motion || !selectable || route === 'export';
    return <Vehicle ref={viewer} manifest={activeManifest} baseManifest={cad.baseModel} availableAttachments={cad.attachments} cadPreview={cadPreview}
      cadProgress={cadPreview ? '快速预览 · 正在重建精确 CAD…' : cad.previewProgress}
      viewPreset={view}
      values={activeManifest.values} appearance={appearance} studGrid={diy.grid} pieces={diy.pieces}
      diy={building ? diy.scene : null} selected={selectable && !building ? selected : null}
      hidden={showAll ? [] : hidden} exploded={route === 'structure' && !building ? exploded : 0}
      grid={grid} motion={motion} assemblyFrame={assemblyFrame} onSelect={selectable ? setSelected : undefined}
      onReady={setReady} onLengthRendered={route === 'structure' ? setRenderedLength : undefined}
      onCadRoof={(manifest, grid) => setCadRoof(previous => previous?.manifest === manifest ? previous : {manifest, grid})}/>;
  }
  const sourceName = activeManifest?.source?.name ?? cadModelName;
  const activePart = activeManifest?.parts.find(item => item.id === selected);
  useEffect(() => {
    const ids = new Set(activeManifest?.parts.map(({id}) => id));
    setHidden(current => current.filter(id => ids.has(id)));
    setSelected(current => ids.has(current) ? current : null);
  }, [activeManifest]);
  useEffect(() => {
    setReady(0);
  }, [cad.baseModel]);
  const selectView = (id) => {setView(id); viewer.current?.view(id);};
  const panelTabs = <nav className="local-tabs structure-tabs" aria-label={t("结构工作区")}>{[['parameters', '结构参数'], ['diy', '自由拼搭']].map(([id, title]) => <button key={id} className={pane === id ? 'active' : ''} aria-pressed={pane === id} onClick={() => setPane(id)}>{t(title)}</button>)}</nav>;
  return <div className={'app route-' + route}>
    <header className="topbar">
      <a href="#structure" className="brand" aria-disabled={flashing} onClick={event => {if(flashLock.current)event.preventDefault();}}><img alt="" src={base + 'brand/icon.svg'}/>Sophi atom</a>
      <nav className="navigation" aria-label={t("工作台")}>{sections.map(([id, Icon, title]) => <a href={'#' + id} key={id} aria-disabled={flashing} onClick={event => {if(flashLock.current)event.preventDefault();}} aria-current={route === id ? 'page' : undefined}><Icon size={19}/>{t(title)}</a>)}</nav>
      <button className="button top-save" onClick={saveProject} disabled={!activeManifest}><DownloadSimple />{t("保存项目")}</button>
      <LanguageSelect />
    </header>

    {route === 'structure' && <main className="structure-layout">
      {building ? <DiyLibrary diy={diy}/> : <PartTree manifest={activeManifest} selected={selected} setSelected={setSelected} hidden={hidden} setHidden={setHidden}/>}
      <section className="scene-panel" aria-label={building ? t("自由拼搭三维区域") : t("装配预览")} {...(building ? diy.dropHandlers : {})}>
        <div className="scene-head"><div><h1>{building ? t("自由拼搭") : sourceName}</h1>
          {ready > 0 && renderedLength != null && <div className="scene-source" aria-live="polite">
            {t("预览底座长度 {0} mm", cadPreview?.length_base_1 ?? renderedLength)}
          </div>}</div>
          <div className="view-tools"><div className="segmented">{views.map(([id, label]) => (
            <button type="button" className={view === id ? 'active' : ''} key={id} aria-pressed={view === id}
              onClick={() => selectView(id)}>
              {t(label)}
            </button>
          ))}</div><button className={'button icon ' + (grid ? 'active' : '')} aria-label={t("显示网格")} aria-pressed={grid} onClick={() => setGrid(!grid)}><GridFour /></button></div>
        </div>
        {model()}
        <div className="scene-foot">{building ? <span aria-live="polite">{diy.message ? t(diy.message) : t("拖入组件，或先选组件再点击凸点")}</span> : <label><Stack size={17}/>{t("爆炸视图")}<input type="range" aria-label={t("爆炸程度")} min="0" max="1" step=".01" value={exploded} onChange={event => setExploded(Number(event.target.value))}/></label>}<span>{building ? t("{0} 个拼搭件", diy.pieces.length) : ready ? t("{0} 个零件", ready) : t("装配预览")} <i/>{" " + t("毫米")}</span></div>
        {!building && activePart && <div className="selected-part"><Cube size={16}/><b>{t(activePart.name)}</b><button className="button icon" aria-label={t("取消选中")} onClick={() => setSelected(null)}><X size={15}/></button></div>}
      </section>
      <aside className="inspector">
        <div className="rail-heading">{panelTabs}</div>
        <div className="inspector-body">{building ? <DiyInspector diy={diy}/> : <CadPanel cad={cad}/>}</div>
      </aside>
    </main>}

    {route === 'assembly' && <main><AssemblyGuide manifest={activeManifest} ready={ready > 0} scene={model}/></main>}

    {route === 'appearance' && <AppearancePanel scene={model} colors={appearance.makerColors}
      attachments={cad.attachments} appearance={appearance}
      setAttachment={(id, mounted) => setAppearance(current => ({...current, [id]: mounted}))}
      setColor={(id, color) => setAppearance(current => ({...current, makerColors: {...current.makerColors, [id]: color}}))}/>}

    {route === 'motion' && <main><Motion plan={plan} setPlan={setPlan} hardware={hardware} setHardware={setHardware} scene={model} nativeCad flashing={flashing} onFlashBusyChange={onFlashBusyChange}/></main>}

    {route === 'export' && <main className="export-layout"><section className="export-copy">
      <h1>{t("导出项目")}</h1><p>{t("保存结构参数、动作程序和控制代码，便于继续编辑或在另一台电脑恢复。")}</p>
      <div className="export-options">
        <ExportOption icon={Cube} title={t("STEP 实体装配")} detail={t("根据当前参数生成 STEP 实体装配。")} action={t(cad.busy ? "正在生成 CAD…" : "下载 STEP")} disabled={!cad.canDownload} run={cad.download}/>
        <ExportOption icon={BoxArrowDown} title={t("完整项目包")} detail={t("参数 JSON、三维装配、动作代码、Arduino 源码和 ESP-IDF 热点控制工程")} action={packing ? t("正在打包…") : t("下载 ZIP")} disabled={!ready || cad.dirty || packing} run={exportBundle}/>
        <ExportOption icon={Cube} title={t("当前三维装配")} detail={t("GLB 格式，保留当前装配参数，用于三维查看与交换")} action={t("下载 GLB")} disabled={!ready || cad.dirty} run={async () => {try {saveFile('ServoCar-preview.glb', await viewer.current.exportMesh(), 'model/gltf-binary');} catch (cause) {setNotice(cause.message);}}}/>
        <ExportOption icon={Cube} title={t("Fusion 装配网格")} detail={t("STL 格式，在 Fusion 中使用「插入网格」并选择毫米")} action={t("下载 STL")} disabled={!ready || cad.dirty} run={async () => {try {saveFile('ServoCar-Fusion-mm.stl', await viewer.current.exportStl());} catch (cause) {setNotice(cause.message);}}}/>
        <ExportOption icon={DownloadSimple} title={t("项目参数")} detail={t("JSON 格式，包含装配配置、动作和板卡设置")} action={t("保存 JSON")} disabled={!activeManifest} run={saveProject}/>
        <ExportOption icon={UploadSimple} title={t("载入已有项目")} detail={t("使用此工作台导出的同一车型参数文件")} action={t("导入 JSON")} disabled={!activeManifest} run={() => importer.current.click()}/>
      </div>
      <CadStatus cad={cad}/>
      <p className="hint">{t("GLB 是装配网格。需要修改原生设计特征时，请打开你的 Fusion 归档。")}</p>
    </section><section className="export-scene" aria-label={t("待导出的三维装配")}>{model()}</section></main>}

    <footer className="footer"><span>{activeManifest?.source?.revision ? t("Fusion 装配 · rev {0}", activeManifest.source.revision) : t(sourceName)}</span><div><a href="https://sophimotion.github.io/AE/#foldbot" target="_blank" rel="noreferrer">{t("FoldBot 参考") + " "}<ArrowSquareOut/></a><a href="https://sophimotion.github.io/AE/?project=public-sophicore-wave" target="_blank" rel="noreferrer">Sophicore Wave <ArrowSquareOut/></a></div></footer>
    <input hidden ref={importer} type="file" accept="application/json,.json" onChange={event => {importFile(event.target.files?.[0]); event.target.value = '';}}/>
    {notice && <div className="toast" role="status"><span>{notice.startsWith('导出失败：') ? t('导出失败：') + t(notice.slice('导出失败：'.length)) : t(notice)}</span><button className="button icon" aria-label={t("关闭消息")} onClick={() => setNotice('')}><X/></button></div>}
  </div>;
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

function ExportOption({icon: Icon, title, detail, action, disabled, run}) {
  return <div className="export-row"><span className="file-icon"><Icon size={22}/></span><div><b>{title}</b><p>{detail}</p></div><button className="button" disabled={disabled} onClick={run}><ArrowDown size={14}/>{action}</button></div>;
}
