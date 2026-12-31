import {useState} from 'react';
import {ArrowDown, BoxArrowDown, Cube, DownloadSimple, FileCode, LockKey, LockKeyOpen, UploadSimple} from '@phosphor-icons/react';
import {allowExport} from './exportGate.mjs';
import {useLanguage} from './i18n.jsx';
import {modelAssetUrl, saveFile} from './project.mjs';
import {CadStatus} from './MakerCad.jsx';

function ExportOption({icon: Icon, title, detail, action, disabled, run}) {
  return <div className="export-row">
    <span className="file-icon"><Icon size={23} weight="duotone"/></span>
    <div><b>{title}</b>{detail && <p>{detail}</p>}</div>
    <button type="button" className="button" disabled={disabled} onClick={run}>
      <ArrowDown size={15} weight="bold"/>{action}
    </button>
  </div>;
}

export default function ExportPanel({cad, ready, viewer, packing, saveProject, exportBundle, importProject, notify}) {
  const {t}=useLanguage();
  const [unlocked,setUnlocked]=useState(false), [busy,setBusy]=useState('');
  const disabled=!!busy||packing||cad.busy;
  const waiting=!ready||cad.dirty||disabled;
  async function output(format,generate) {
    if(disabled)return;
    setBusy(format);
    try { await generate(); }
    catch(error){notify('导出失败：'+error.message);}
    finally{setBusy('');}
  }
  const action=(id,standard)=>busy===id?t('正在导出…'):t(standard);
  async function downloadAttachment(part) {
    const response=await fetch(modelAssetUrl(part.step,part.sha256));
    if(!response.ok)throw Error(t('附件下载失败。'));
    saveFile(part.step,await response.blob(),'model/step');
  }
  return <section className="export-copy">
    <h1>{t('导出项目')}</h1>
    <p>{t('选择文件格式，下载当前小车模型。')}</p>
    <div className="export-options">
      <ExportOption icon={Cube} title={t('STL · 3D 打印')} detail={t('毫米单位，适用于切片软件和 Fusion。')}
        action={action('stl','下载 STL')} disabled={waiting}
        run={()=>output('stl',async()=>saveFile('ServoCar-Fusion-mm.stl',await viewer.current.exportStl(),'model/stl'))}/>
      <ExportOption icon={BoxArrowDown} title={t('GLB · 彩色模型')} detail={t('保留颜色与零件位置，适合三维展示。')}
        action={action('glb','下载 GLB')} disabled={waiting}
        run={()=>output('glb',async()=>saveFile('ServoCar-preview.glb',await viewer.current.exportMesh(),'model/gltf-binary'))}/>
    </div>
    {(!ready&&!cad.error)?<p className="hint" role="status">{t('正在读取装配网格…')}</p>:<CadStatus cad={cad}/>}
    <button type="button" className="text-button extra-exports" disabled={disabled} aria-expanded={unlocked}
      onClick={async()=>setUnlocked(!unlocked && await allowExport())}>
      {unlocked?<LockKeyOpen size={16}/>:<LockKey size={16}/>}{t(unlocked?'锁定其他导出':'更多导出')}
    </button>
    {unlocked&&<div className="export-options restricted-exports">
      <ExportOption icon={Cube} title={t('STEP 实体装配')} detail={t('根据当前参数生成 STEP 实体装配。')}
        action={action('step','下载 STEP')} disabled={disabled||!cad.canDownload} run={()=>output('step',cad.download)}/>
      <ExportOption icon={BoxArrowDown} title={t('完整项目包')} detail={t('三维模型、项目参数和控制代码')}
        action={t(packing?'正在打包…':'下载 ZIP')} disabled={waiting} run={exportBundle}/>
      <ExportOption icon={FileCode} title={t('项目参数')} detail={t('JSON 格式，包含装配配置、动作和板卡设置')}
        action={t('保存 JSON')} disabled={!cad.model||disabled||!!cad.error} run={saveProject}/>
      {cad.attachments.map(part=><ExportOption key={part.id} icon={DownloadSimple} title={t(part.part.name)}
        disabled={disabled} action={action(part.id,part.downloadLabel)}
        run={()=>output(part.id,()=>downloadAttachment(part))}/>)}
      <button type="button" className="button project-import" disabled={!cad.model||disabled} onClick={importProject}>
        <UploadSimple size={16}/>{t('导入 JSON')}
      </button>
    </div>}
  </section>;
}
