import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {DownloadSimple,Plugs,UploadSimple,CheckCircle,WifiHigh,Cpu,Code,Eye,EyeSlash} from '@phosphor-icons/react';
import {BrowserFlasher,prepareFirmware,validateCatalogue,configureFirmwareWifi} from './browserFlash.mjs';
import {validateWifiSettings} from './wifiConfig.mjs';
import {base,downloadAsset} from './project.mjs';
import {allowExport} from './exportGate.mjs';
import {useLanguage} from './i18n.jsx';
import {describeMotionStep} from './motionFrames.mjs';

function WifiPassword({password, disabled, onChange}) {
  const {t}=useLanguage();
  const [visible,setVisible]=useState(false);
  useEffect(()=>{if(disabled)setVisible(false);},[disabled]);
  const label=t(visible?'隐藏密码':'显示密码');
  return <span className={onChange?'wifi-password':'wifi-password wifi-default-password'}>
    {onChange ? <input id="ap-password" type={visible?'text':'password'} aria-label="AP Password" value={password}
      maxLength={63} autoComplete="new-password" autoCapitalize="off" spellCheck={false}
      disabled={disabled} onChange={event=>onChange(event.target.value)}/> :
      <b>{visible?password:'••••••••'}</b>}
    <button type="button" className="wifi-reveal" aria-label={label} aria-pressed={visible} title={label}
      disabled={disabled} onClick={()=>setVisible(value=>!value)}>
      {visible?<EyeSlash size={19}/>:<Eye size={19}/>}
    </button>
  </span>;
}

function FlashPlan({steps, ready}) {
  const {t}=useLanguage();
  const seconds=steps.reduce((sum,step)=>sum+step.ms,0)/1000;
  return <div className="flash-plan" role="status">
    <div><strong>{t(ready?'写入内容':'当前动作')}</strong><span>{t('{0} 步',steps.length)} · {seconds} s</span></div>
    <ol>{steps.map((step,i)=><li key={i}>{t(describeMotionStep(step).label)}{step.ms ? ' '+step.ms/1000+' s' : ''}</li>)}</ol>
  </div>;
}

export default function BrowserFlashPanel({plan,board,onBoardChange,disconnectSerial,onBusyChange,runControls,inline=false,wifiDraft,onWifiChange}) {
  const {t}=useLanguage();
  const [catalogue,setCatalogue]=useState(null),[packet,setPacket]=useState(null),[device,setDevice]=useState(null);
  const [phase,setPhase]=useState('idle'),[progress,setProgress]=useState(0),[checked,setChecked]=useState(false);
  const [error,setError]=useState(''),[logs,setLogs]=useState([]),[result,setResult]=useState(null);
  const [wifiPacket,setWifiPacket]=useState(null);
  const alive=useRef(true),revision=useRef(0),disconnectRef=useRef(disconnectSerial),flasher=useRef(null);
  disconnectRef.current=disconnectSerial;
  if(!flasher.current)flasher.current=new BrowserFlasher({
    beforeConnect:()=>disconnectRef.current(),
    onLog:line=>{if(alive.current)setLogs(previous=>[...previous.slice(-99),line.slice(0,500)]);},
    onProgress:value=>{if(alive.current)setProgress(value);},
  });
  const selected=['esp32c6','esp32s3'].includes(board)?board:'';
  const entry=catalogue?.firmwares.find(item=>item.board===selected);
  const wifi=wifiDraft ?? {ssid:entry?.ssid,password:entry?.password,custom:false};
  const customWifi=!!packet && wifi.custom;
  const busy=['loading','connecting','writing'].includes(phase);
  const supported=typeof navigator!=='undefined'&&!!navigator.serial&&globalThis.isSecureContext;
  let wifiError='';if(customWifi)try{validateWifiSettings(wifi);}catch(cause){wifiError=cause.message;}
  const ssid=customWifi?wifi.ssid:packet?.entry.ssid;
  const password=customWifi?wifi.password:packet?.entry.password;
  const effectivePacket=packet && wifiPacket?.base===packet && wifiPacket.plan===plan &&
    wifiPacket.value.entry.ssid===ssid && wifiPacket.value.entry.password===password && !wifiError ? wifiPacket.value : null;
  useEffect(()=>{
    let cancelled=false;setWifiPacket(null);
    if(packet&&!wifiError)configureFirmwareWifi(packet,{ssid,password},plan)
      .then(value=>{if(!cancelled)setWifiPacket({base:packet,value,plan});})
      .catch(cause=>{if(!cancelled)setError(cause.message);});
    return()=>{cancelled=true;};
  },[packet,plan,ssid,password,wifiError]);
  useLayoutEffect(()=>{onBusyChange?.(busy);return()=>onBusyChange?.(false);},[busy,onBusyChange]);
  useEffect(()=>{
    alive.current=true;const abort=new AbortController();
    fetch(base+'firmware/catalog.json',{cache:'no-store',signal:abort.signal}).then(async response=>{
      if(!response.ok)throw Error('无法载入固件目录。');return validateCatalogue(await response.json());
    }).then(value=>{if(alive.current)setCatalogue(value);}).catch(cause=>{if(alive.current&&cause.name!=='AbortError')setError(cause.message);});
    return()=>{alive.current=false;++revision.current;abort.abort();void flasher.current.disconnect();};
  },[]);
  useEffect(()=>{
    if(inline && entry)void load();
  },[inline,entry]);
  // A connected loader is bound to the exact bytes reviewed by the user.
  // Retain the verified base files but require a fresh connection after edits.
  useEffect(()=>{
    if(!packet)return;
    void flasher.current.disconnect();
    setDevice(null);setChecked(false);setResult(null);setProgress(0);setPhase('prepared');setError('');
    setLogs([t('固件已载入，SHA-256 与镜像芯片校验通过。')]);
  },[plan,packet]);
  useEffect(()=>{
    const warn=event=>{event.preventDefault();event.returnValue='';};
    if(phase==='writing')window.addEventListener('beforeunload',warn);
    return()=>window.removeEventListener('beforeunload',warn);
  },[phase]);

  async function load() {
    if(!entry||busy||device)return;const ticket=++revision.current;
    setPhase('loading');setError('');setPacket(null);setResult(null);setLogs([]);setProgress(0);setChecked(false);
    try{
      const prepared=await prepareFirmware(entry,{baseUrl:new URL(base,document.baseURI).href});
      if(!alive.current||ticket!==revision.current)return;
      setPacket(prepared);setPhase('prepared');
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
    try{const done=await flasher.current.flash(current);if(alive.current){setResult({...done,ssid:current.entry.ssid});setPhase('done');}}
    catch(cause){if(alive.current){setError(cause.message+' 请重新连接后重试烧录。');setPhase('prepared');}}
    finally{if(alive.current)setDevice(null);}
  }
  function editWifi(next){onWifiChange(next);setChecked(false);setResult(null);setProgress(0);setError('');if(packet)setPhase('prepared');}
  const connectButton=<button className="button" disabled={!supported||(!device&&!effectivePacket)||busy} onClick={device?disconnect:connect}>
    <Plugs size={17}/>{phase==='connecting'?t('正在识别芯片…'):device?t('断开烧录串口'):t('选择 USB 并连接')}
  </button>;
  const recognized=device&&<p className="flash-device" role="status"><CheckCircle size={17}/>{t('已识别')} {device.chip} · {device.flashSize/1048576} MB</p>;
  return <div className="browser-flash" aria-label={t('MakerFire 网页烧录')}>
    <div className="motion-board-heading"><Cpu size={20}/><h3>{t(inline?'当前编排 · USB 烧录':'选择板卡，载入动作')}</h3>
      {effectivePacket && <span role="status"><CheckCircle size={16}/>{t('动作已载入')}</span>}</div>
    {!supported&&<p className="error" role="alert">{t('此浏览器不能访问 USB 串口。请在电脑上使用 Chrome 或 Edge，并通过 HTTPS 或 localhost 打开。')}</p>}
    <label className="flash-board-label">{t('目标板卡')}<select aria-label={t('网页烧录目标板卡')} value={selected} disabled={busy||!!device} onChange={event=>onBoardChange(event.target.value)}>
      {!selected&&<option value="" disabled>{t('选择支持网页烧录的板卡')}</option>}
      <option value="esp32c6">Seeed Studio XIAO ESP32-C6</option><option value="esp32s3">Seeed Studio XIAO ESP32S3</option>
    </select></label>
    {packet&&<FlashPlan steps={effectivePacket?.entry.motionPlan ?? plan} ready={!!effectivePacket}/>}
    {entry&&(!inline||!packet)&&<section className="flash-firmware-info">
      <h3>{entry.chip} · MakerFire</h3>
      <dl><div><dt>{t('左轮 J7')}</dt><dd>D8 / GPIO{entry.pins[0]}</dd></div><div><dt>{t('右轮 J8')}</dt><dd>D9 / GPIO{entry.pins[1]}</dd></div><div><dt>Flash</dt><dd>{entry.flashSize/1048576} MB</dd></div></dl>
      <p className="hint">{t('同时写入当前动作和热点遥控程序。舵机中位和方向由实车控制页校准。')}</p>
      <div className="button-row"><button className={effectivePacket?'button':'primary'} disabled={busy||!!device||!!packet} onClick={load}><DownloadSimple size={17}/>{phase==='loading'?t('正在载入并校验…'):packet?t('固件已就绪'):t('准备当前动作')}</button><button className="text-button" disabled={busy||!!device} onClick={async ()=>{if(await allowExport())await downloadAsset(base+entry.source);}}><Code size={16}/>{t('下载对应源码')}</button></div>
    </section>}
    <section className="station-actions flash-wifi">
      <h3><WifiHigh size={19} weight="bold"/>{t('Wi-Fi 设置')}</h3>
      <label className="checkline"><input type="checkbox" aria-label={t('修改 Wi-Fi 名称和密码')} checked={customWifi} disabled={!packet?.entry.wifiConfig||busy||!!device} onChange={event=>editWifi({...wifi,custom:event.target.checked})}/>{t('修改 Wi-Fi 名称和密码（可选）')}</label>
      {!packet?<p className="hint">{t('准备好当前动作后，可以修改 Wi-Fi。')}</p>:customWifi?<>
        <div className="flash-wifi-inputs">
          <label>{t('Wi-Fi 名称（AP SSID）')}<input type="text" aria-label="AP SSID" value={wifi.ssid} maxLength={32} autoComplete="off" spellCheck={false} disabled={busy||!!device} onChange={event=>editWifi({...wifi,ssid:event.target.value})} placeholder="MakerFire-01"/></label>
          <div><label htmlFor="ap-password">{t('Wi-Fi 密码（AP Password）')}</label>
            <WifiPassword password={wifi.password} disabled={busy||!!device} onChange={password=>editWifi({...wifi,password})}/>
          </div>
        </div>
        <p className="hint">{t('名称最多 32 字节；密码为 8–63 位英文、数字或符号。设置仅随 USB 烧录写入当前小车。')}</p>
        {wifiError&&<p className="error" role="alert">{t(wifiError)}</p>}
      </>:<p className="hint">{t('不勾选时使用默认 Wi-Fi：')} <b>{packet.entry.ssid}</b> · {t('密码')} <WifiPassword password={packet.entry.password} disabled={busy||!!device}/></p>}
    </section>
    {!inline&&<section className="station-actions">
      <h3><Plugs size={18}/>{t('连接 USB 控制器')}</h3>
      <p className="hint">{t('关闭 Arduino 串口监视器，用 USB 数据线连接 XIAO。选择设备后先识别芯片，不会立即写入。')}</p>
      <div className="button-row">{connectButton}</div>
      {recognized}
    </section>}
    <section className="station-actions">
      {inline ? (recognized || <p className="hint">{t('用 USB 数据线连接主控。选择设备后先识别芯片，确认后才会写入。')}</p>) :
        <h3><UploadSimple size={18}/>{t('开始烧录')}</h3>}
      <label className="checkline"><input type="checkbox" checked={checked} disabled={!device||busy} onChange={event=>setChecked(event.target.checked)}/>{t('已核对板卡，断开舵机动力电源，确认替换原固件')}</label>
      <div className="button-row">
        {inline&&connectButton}
        <button className="primary" disabled={!effectivePacket||!device||!checked||busy} onClick={flash}><UploadSimple size={17}/>{phase==='writing'?t('正在写入并校验…'):t('开始烧录')}</button>
      </div>
      {(!inline||phase==='writing'||progress>0)&&<>
        <div className="flash-progress"><progress aria-label={t('固件烧录进度')} max="1" value={progress}/><span className="mono">{Math.floor(progress*100)}%</span></div>
        <p className="hint">{t('写入期间保持 USB 连接。仅写入所列固件片段，不执行整片擦除。')}</p>
      </>}
    </section>
    {result&&<section className="flash-success">
      <h3 role="status"><CheckCircle size={20}/>{t('写入与校验成功')}</h3>
      {result.needsReset&&<p>{t('USB 复位未完成，请松开 BOOT 后短按一次 RST。')}</p>}
      {effectivePacket?.entry.motionPlan.length>1&&<>
        <p>{t('小车上电保持静止。连接 USB 串口并确认接线后，点击“运行板内程序”。')}</p>
        {runControls}
      </>}
      <p>{t('手机连接热点')} <b>{result.ssid}</b> · <a href="http://192.168.4.1/" target="_blank" rel="noreferrer">{t('打开实车控制页')}</a></p>
    </section>}
    {error&&<p className="error" role="alert">{t(error)}</p>}
    {logs.length>0&&<details className="flash-log" open={busy||!!error}><summary>{t('烧录日志')}</summary><pre className="mono">{logs.map(line=>t(line)).join('\n')}</pre></details>}
  </div>;
}
