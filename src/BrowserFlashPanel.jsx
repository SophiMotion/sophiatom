import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {DownloadSimple,Plugs,UploadSimple,CheckCircle} from '@phosphor-icons/react';
import {BrowserFlasher,prepareFirmware,validateCatalogue,configureFirmwareWifi} from './browserFlash.mjs';
import {validateWifiSettings} from './wifiConfig.mjs';
import {base} from './project.mjs';
import {useLanguage} from './i18n.jsx';

export default function BrowserFlashPanel({board,onBoardChange,disconnectSerial,onBusyChange}) {
  const {t}=useLanguage();
  const [catalogue,setCatalogue]=useState(null),[packet,setPacket]=useState(null),[device,setDevice]=useState(null);
  const [phase,setPhase]=useState('idle'),[progress,setProgress]=useState(0),[checked,setChecked]=useState(false);
  const [error,setError]=useState(''),[logs,setLogs]=useState([]),[result,setResult]=useState(null);
  const [customWifi,setCustomWifi]=useState(false),[wifi,setWifi]=useState({ssid:'',password:''}),[wifiPacket,setWifiPacket]=useState(null);
  const alive=useRef(true),revision=useRef(0),disconnectRef=useRef(disconnectSerial),flasher=useRef(null);
  disconnectRef.current=disconnectSerial;
  if(!flasher.current)flasher.current=new BrowserFlasher({
    beforeConnect:()=>disconnectRef.current(),
    onLog:line=>{if(alive.current)setLogs(previous=>[...previous.slice(-99),line.slice(0,500)]);},
    onProgress:value=>{if(alive.current)setProgress(value);},
  });
  const selected=['esp32c6','esp32s3'].includes(board)?board:'esp32c6';
  const entry=catalogue?.firmwares.find(item=>item.board===selected);
  const busy=['loading','connecting','writing'].includes(phase);
  const supported=typeof navigator!=='undefined'&&!!navigator.serial&&globalThis.isSecureContext;
  let wifiError='';if(customWifi)try{validateWifiSettings(wifi);}catch(cause){wifiError=cause.message;}
  const effectivePacket=customWifi?(wifiPacket?.base===packet&&wifiPacket.value.entry.ssid===wifi.ssid&&wifiPacket.value.entry.password===wifi.password&&!wifiError?wifiPacket.value:null):packet;
  useEffect(()=>{
    let cancelled=false;setWifiPacket(null);
    if(packet&&customWifi&&!wifiError)configureFirmwareWifi(packet,wifi).then(value=>{if(!cancelled)setWifiPacket({base:packet,value});}).catch(cause=>{if(!cancelled)setError(cause.message);});
    return()=>{cancelled=true;};
  },[packet,customWifi,wifi.ssid,wifi.password,wifiError]);
  useLayoutEffect(()=>{onBusyChange?.(busy);return()=>onBusyChange?.(false);},[busy,onBusyChange]);
  useEffect(()=>{
    alive.current=true;const abort=new AbortController();
    fetch(base+'firmware/catalog.json',{cache:'no-store',signal:abort.signal}).then(async response=>{
      if(!response.ok)throw Error('无法载入固件目录。');return validateCatalogue(await response.json());
    }).then(value=>{if(alive.current)setCatalogue(value);}).catch(cause=>{if(alive.current&&cause.name!=='AbortError')setError(cause.message);});
    return()=>{alive.current=false;++revision.current;abort.abort();void flasher.current.disconnect();};
  },[]);
  useEffect(()=>{
    ++revision.current;void flasher.current.disconnect();setPacket(null);setDevice(null);setChecked(false);setResult(null);setProgress(0);setPhase('idle');setError('');setLogs([]);setCustomWifi(false);setWifiPacket(null);
  },[selected]);
  useEffect(()=>{
    const warn=event=>{event.preventDefault();event.returnValue='';};
    if(phase==='writing')window.addEventListener('beforeunload',warn);
    return()=>window.removeEventListener('beforeunload',warn);
  },[phase]);

  async function load() {
    if(!entry||busy||device)return;const ticket=++revision.current;
    setPhase('loading');setError('');setPacket(null);setResult(null);setLogs([]);setProgress(0);setChecked(false);setCustomWifi(false);setWifi({ssid:entry.ssid,password:entry.password});
    try{
      const prepared=await prepareFirmware(entry,{baseUrl:new URL(base,document.baseURI).href});
      if(!alive.current||ticket!==revision.current)return;
      setPacket(prepared);setPhase('prepared');setLogs([t('固件已载入，SHA-256 与镜像芯片校验通过。')]);
    }catch(cause){if(alive.current&&ticket===revision.current){setError(cause.message);setPhase('idle');}}
  }
  async function connect() {
    if(!effectivePacket||busy||device)return;setError('');setResult(null);setPhase('connecting');
    try{const found=await flasher.current.connect(effectivePacket);if(alive.current){setDevice(found);setPhase('connected');}}
    catch(cause){if(alive.current){setError(cause.name==='NotFoundError'?'已取消串口选择。':cause.message);setDevice(null);setPhase('prepared');}}
  }
  async function disconnect() {
    if(busy)return;await flasher.current.disconnect();setDevice(null);setChecked(false);setPhase(packet?'prepared':'idle');
  }
  async function flash() {
    if(!effectivePacket||!device||!checked||busy)return;const current=effectivePacket;setPhase('writing');setError('');setResult(null);setChecked(false);setProgress(0);
    try{const done=await flasher.current.flash(current);if(alive.current){setResult({...done,ssid:current.entry.ssid,password:current.entry.password});setPhase('done');}}
    catch(cause){if(alive.current){setError(cause.message+' 请重新连接后重试烧录。');setPhase('prepared');}}
    finally{if(alive.current)setDevice(null);}
  }
  function editWifi(next){setWifi(next);setChecked(false);setResult(null);setProgress(0);if(packet)setPhase('prepared');}
  return <div className="browser-flash" aria-label={t('MakerFire 网页烧录')}>
    <p className="hint">{t('选择已有的 MakerFire C6 或 S3 程序，载入后通过 USB 直接写入。支持 GitHub Pages，无需本机编译服务。')}</p>
    {!supported&&<p className="error" role="alert">{t('此浏览器不能访问 USB 串口。请在电脑上使用 Chrome 或 Edge，并通过 HTTPS 或 localhost 打开。')}</p>}
    <label className="flash-board-label">{t('目标板卡')}<select aria-label={t('网页烧录目标板卡')} value={selected} disabled={busy||!!device} onChange={event=>onBoardChange(event.target.value)}>
      <option value="esp32c6">Seeed Studio XIAO ESP32-C6</option><option value="esp32s3">Seeed Studio XIAO ESP32S3</option>
    </select></label>
    {entry&&<section className="flash-firmware-info">
      <h3>{entry.label}</h3>
      <dl><div><dt>{t('左轮 J7')}</dt><dd>D8 / GPIO{entry.pins[0]}</dd></div><div><dt>{t('右轮 J8')}</dt><dd>D9 / GPIO{entry.pins[1]}</dd></div><div><dt>Flash</dt><dd>{entry.flashSize/1048576} MB</dd></div></dl>
      <p className="hint">{t('烧录内容为已编译的热点遥控程序。舵机中位和方向在实车控制页中校准。')}</p>
      <div className="button-row"><button className="button" disabled={busy||!!device} onClick={load}><DownloadSimple size={17}/>{phase==='loading'?t('正在载入并校验…'):t('载入所选程序')}</button><a className="text-button" href={base+entry.source} download><DownloadSimple size={16}/>{t('下载对应源码')}</a></div>
    </section>}
    <section className="station-actions flash-wifi">
      <h3>{t('Wi-Fi 设置')}</h3>
      <label className="checkline"><input type="checkbox" aria-label={t('修改 Wi-Fi 名称和密码')} checked={customWifi} disabled={!packet?.entry.wifiConfig||busy||!!device} onChange={event=>{setCustomWifi(event.target.checked);setChecked(false);setResult(null);setProgress(0);setPhase('prepared');}}/>{t('修改 Wi-Fi 名称和密码（可选）')}</label>
      {!packet?<p className="hint">{t('先载入所选程序，再选择是否修改 Wi-Fi。')}</p>:customWifi?<>
        <div className="flash-wifi-inputs"><label>{t('Wi-Fi 名称（AP SSID）')}<input type="text" aria-label="AP SSID" value={wifi.ssid} maxLength={32} autoComplete="off" spellCheck={false} disabled={busy||!!device} onChange={event=>editWifi({...wifi,ssid:event.target.value})} placeholder="MakerFire-01"/></label><label>{t('Wi-Fi 密码（AP Password）')}<input type="password" aria-label="AP Password" value={wifi.password} maxLength={63} autoComplete="new-password" disabled={busy||!!device} onChange={event=>editWifi({...wifi,password:event.target.value})}/></label></div>
        <p className="hint">{t('名称最多 32 字节；密码为 8–63 位英文、数字或符号。设置仅随 USB 烧录写入当前小车。')}</p>
        {wifiError&&<p className="error" role="alert">{t(wifiError)}</p>}
      </>:<p className="hint">{t('不勾选时使用默认 Wi-Fi：')} <b>{packet.entry.ssid}</b> · {t('密码')} <b>{packet.entry.password}</b></p>}
    </section>
    <section className="station-actions">
      <h3>{t('1. 连接 USB 控制器')}</h3>
      <p className="hint">{t('关闭 Arduino 串口监视器，用 USB 数据线连接 XIAO。选择设备后先识别芯片，不会立即写入。')}</p>
      <div className="button-row"><button className="button" disabled={!supported||!effectivePacket||busy} onClick={device?disconnect:connect}><Plugs size={17}/>{phase==='connecting'?t('正在识别芯片…'):device?t('断开烧录串口'):t('选择 USB 并连接')}</button></div>
      {device&&<p className="flash-device" role="status"><CheckCircle size={17}/>{t('已识别')} {device.chip} · {device.flashSize/1048576} MB</p>}
      {!packet&&<p className="hint">{t('请先载入所选程序。')}</p>}
    </section>
    <section className="station-actions">
      <h3>{t('2. 开始烧录')}</h3>
      <label className="checkline"><input type="checkbox" checked={checked} disabled={!device||busy} onChange={event=>setChecked(event.target.checked)}/>{t('已核对识别的芯片，确认写入所选程序并替换当前应用固件')}</label>
      <button className="primary" disabled={!effectivePacket||!device||!checked||busy} onClick={flash}><UploadSimple size={17}/>{phase==='writing'?t('正在写入并校验…'):t('开始烧录')}</button>
      <div className="flash-progress"><progress aria-label={t('固件烧录进度')} max="1" value={progress}/><span className="mono">{Math.floor(progress*100)}%</span></div>
      <p className="hint">{t('写入期间保持 USB 连接。仅写入所列固件片段，不执行整片擦除。')}</p>
    </section>
    {result&&<section className="flash-success" role="status"><h3><CheckCircle size={20}/>{t('写入与校验成功')}</h3><p>{t(result.needsReset?'USB 复位未完成，请松开 BOOT 后短按一次 RST。':'固件已写入，已发送重启命令。')}</p><p>{t('手机连接热点')} <b>{result.ssid}</b> · {t('密码')} <b>{result.password}</b></p><a className="button" href="http://192.168.4.1/" target="_blank" rel="noreferrer">{t('打开实车控制页')}</a></section>}
    {error&&<p className="error" role="alert">{t(error)}</p>}
    {logs.length>0&&<details className="flash-log" open={busy||!!error}><summary>{t('烧录日志')}</summary><pre className="mono">{logs.join('\n')}</pre></details>}
    <p className="hint flash-boundary">{t('当前动作列表的重新编译继续使用“本机动作编译”。本页载入的是对应源码生成的 MakerFire 遥控固件，烧录后通过小车热点控制。')}</p>
  </div>;
}
