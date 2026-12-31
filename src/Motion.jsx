import {useLanguage} from './i18n.jsx';
import {translate} from './translations.mjs';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import WorkshopStation, {WebFlash} from './WorkshopStation.jsx';
import WorkshopGuide from './WorkshopGuide.jsx';
import MotionFrames from './MotionFrames.jsx';
import {currentMotionStep, describeMotionStep} from './motionFrames.mjs';
import MotionEditor from './MotionEditor.jsx';
import {wheelPose} from './motionPose.mjs';
import {allowExport} from './exportGate.mjs';
import './motionStudio.css';
import {ArrowsClockwise, Check, DownloadSimple, Pause, Play, Plugs, Sparkle, Stop, WarningCircle} from '@phosphor-icons/react';
import {askMotionProvider} from './assistant.mjs';
import {compileMotion, DEFAULT_PROMPT, generateFirmware, readArduinoPlan, mosaicoV4Hardware, planText, SERIAL_BAUD, timeline, validatePlan, xiaoS3Hardware} from './control.mjs';
import {saveFile} from './project.mjs';
import {ServoSerial} from './serial.mjs';

const examples = [
  ['前进并转向', DEFAULT_PROMPT],
  ['原地左右转', '以 35% 速度左转 800 毫秒，然后以 35% 速度右转 800 毫秒，最后停止'],
  ['前进再倒车', '以 30% 速度前进 1 秒，等待 500 毫秒，再以 30% 速度后退 1 秒，最后停止'],
];

export default function Motion({plan, setPlan, hardware, setHardware, scene, nativeCad, flashing, onFlashBusyChange}) {
  const {language, t} = useLanguage();
  const [example, setExample] = useState(DEFAULT_PROMPT);
  const [intentDraft, setIntentDraft] = useState(null);
  const intent = intentDraft ?? translate(language === 'zh-CN' ? language : 'en', example);
  const [candidate, setCandidate] = useState(null);
  const [error, setError] = useState('');
  const [engine, setEngine] = useState({endpoint: '', model: '', apiKey: ''});
  const [asking, setAsking] = useState(false);
  const [codeDraft, setCodeDraft] = useState(planText(plan));
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [status, setStatus] = useState('offline');
  const [armed, setArmed] = useState(false);
  const [pane, setPane] = useState(() => new URLSearchParams(location.hash.split('?')[1]).get('panel') === 'station' ? 'station' : 'actions');
  const [editFirmware, setEditFirmware] = useState(null);
  const firmwareArea = useRef(null);
  const [workshopDevice, setWorkshopDevice] = useState(false);
  const [running, setRunning] = useState(false);
  const [flashSource, setFlashSource] = useState(false);
  const [inlineFlash, setInlineFlash] = useState(false);
  const [wifiDrafts, setWifiDrafts] = useState({});
  const flashArea = useRef(null);
  const playback = useRef(null);
  const onboard = useRef(null);
  const serial = useRef(null);
  const ask = useRef(null);
  const connection = useRef(false);
  const segments = useMemo(() => timeline(plan), [plan]);
  const duration = segments.at(-1)?.end ?? 0;
  const activeIndex = currentMotionStep(segments, elapsed);
  const active = segments[activeIndex] ?? {left: 0, right: 0};
  let firmware = '';
  let firmwareError = '';
  try { firmware = generateFirmware(plan, hardware); }
  catch (cause) { firmwareError = cause.message; }

  useEffect(() => {
    const area = firmwareArea.current;
    if (pane !== 'firmware' || editFirmware !== null || !area || !firmware) return;
    const lines = firmware.split('\n');
    const index = lines.findIndex(line => line.includes('constexpr Step PROGRAM[]')) + 1 + activeIndex;
    area.scrollTop = Math.max(0, (index - 3) * parseFloat(getComputedStyle(area).lineHeight));
    const start = lines.slice(0, index).join('\n').length + 1;
    area.setSelectionRange(start, start + lines[index].length);
  }, [pane, activeIndex, firmware, editFirmware]);

  function showError(cause) { setError(cause.message ?? String(cause)); }
  function haltPreview() {
    if (playback.current !== null) cancelAnimationFrame(playback.current);
    playback.current = null;
    setPlaying(false);
  }
  const haltDevice = useCallback(() => {
    if (onboard.current) clearInterval(onboard.current.timer);
    onboard.current = null;
    setRunning(false);
    setArmed(false);
    if (serial.current?.status === 'ready') void serial.current.send('STOP').catch(() => {});
  }, []);
  const disconnectSerial = useCallback(() => {
    haltDevice();
    return serial.current.disconnect();
  }, [haltDevice]);
  function stop() { haltPreview(); haltDevice(); }
  function onStatus(next) {
    setStatus(next);
    if (next === 'offline') { haltDevice(); setWorkshopDevice(false); }
  }
  function onSerialLine(line) {
    if (line === 'INFO WORKSHOP/1') setWorkshopDevice(true);
    if (line === 'INFO LIVE/1') setError('板内没有可运行的动作，请添加动作后重新烧录。');
    if (/^(?:STOP |ERR )/.test(line) && onboard.current) {
      haltDevice();
      if (line.startsWith('ERR ')) setError(line);
    }
  }
  if (!serial.current) serial.current = new ServoSerial(onStatus, onSerialLine);

  useEffect(() => {
    const stopWhenHidden = () => { if (document.hidden) stop(); };
    document.addEventListener('visibilitychange', stopWhenHidden);
    window.addEventListener('blur', stop);
    return () => {
      document.removeEventListener('visibilitychange', stopWhenHidden);
      window.removeEventListener('blur', stop);
      if (playback.current !== null) cancelAnimationFrame(playback.current);
      haltDevice();
      ask.current?.abort();
      serial.current?.disconnect().catch(() => {});
    };
  }, []);

  function playFrom(offset, duration) {
    haltPreview();
    haltDevice();
    if (!duration) return;
    const start = performance.now() - offset;
    setPlaying(true);
    const tick = (now) => {
      const time = Math.min(Math.max(now - start, 0), duration);
      setElapsed(time);
      if (time < duration) playback.current = requestAnimationFrame(tick);
      else { playback.current = null; setPlaying(false); }
    };
    playback.current = requestAnimationFrame(tick);
  }

  function preview() {
    if (playing) { haltPreview(); return; }
    playFrom(elapsed >= duration ? 0 : elapsed, duration);
  }
  function restartPreview(next) {
    setElapsed(0);
    playFrom(0, timeline(next).at(-1).end);
  }

  async function propose(useAI = false) {
    if (asking) return;
    setCandidate(null);
    setError('');
    try {
      if (!useAI) { setCandidate(compileMotion(intent)); return; }
      setAsking(true);
      ask.current = new AbortController();
      const timeout = setTimeout(() => ask.current?.abort(), 25000);
      try { setCandidate(validatePlan(await askMotionProvider({...engine, prompt: intent, previous: plan, signal: ask.current.signal}))); }
      finally { clearTimeout(timeout); setAsking(false); ask.current = null; }
    } catch (cause) { showError(cause); }
  }
  function apply(next, index=0) {
    stop();
    setPlan(next); setCodeDraft(planText(next)); setElapsed(timeline(next)[index]?.start ?? 0);
    setCandidate(null); setError(''); setEditFirmware(null);
  }
  function edit(value) {
    stop(); setError(''); setCandidate(null); setCodeDraft(value);
  }
  async function selectSerial() {
    if (connection.current) return;
    connection.current = true;
    setError('');
    try {
      if (status === 'ready') await disconnectSerial();
      else {
        await serial.current.connect(SERIAL_BAUD);
        if (serial.current.status === 'ready') await serial.current.send('INFO');
      }
    } catch (cause) {
      if (cause.name !== 'NotFoundError') showError(cause);
    } finally { connection.current = false; }
  }

  async function runOnboard() {
    if (!armed || !workshopDevice || status !== 'ready' || onboard.current) return;
    haltPreview();
    setError('');
    const run = {timer: null};
    onboard.current = run;
    setRunning(true);
    try {
      await serial.current.send('ARM');
      if (onboard.current !== run) return;
      await serial.current.send('RUN');
      if (onboard.current !== run) return;
      let writing = false;
      run.timer = setInterval(async () => {
        if (document.hidden) {haltDevice(); return;}
        if (writing || onboard.current !== run) return;
        writing = true;
        try { await serial.current.send('KEEPALIVE'); }
        catch (cause) { haltDevice(); showError(cause); }
        finally {writing = false;}
      }, 100);
    } catch (cause) { haltDevice(); showError(cause); }
  }
  function changePane(next) {
    if (flashing) return;
    if (pane !== next) {
      if (pane === 'firmware' && editFirmware !== null && next === 'station') {
        try {apply(readArduinoPlan(editFirmware, firmware));}
        catch (cause) {showError(cause);return;}
      }
      if (next !== 'actions' && codeDraft !== planText(plan)) {
        try { apply(compileMotion(codeDraft)); }
        catch (cause) {setFlashSource(true); showError(cause); return;}
      }
      stop(); setError(''); setFlashSource(false); setInlineFlash(false);
    }
    setPane(next);
  }
  function changeHardware(value) { stop(); setEditFirmware(null); setHardware(value); }
  function seek(time) { stop(); setElapsed(time); }

  const dirty = codeDraft !== planText(plan);
  // Only the validated plan is handed to either USB entry point. Wi-Fi drafts
  // stay in this view's memory and are independent for each board.
  const webFlash = {
    plan, board:hardware.board, onBusyChange:onFlashBusyChange,
    disconnectSerial,
    runControls:<BoardRunControls status={status} armed={armed} running={running} available={workshopDevice}
      onConnect={selectSerial} onConfirm={setArmed} onStart={runOnboard} onStop={haltDevice} onClose={disconnectSerial}/>,
    onBoardChange:board=>changeHardware(board === 'esp32s3' ? xiaoS3Hardware(hardware) : mosaicoV4Hardware(hardware)),
    wifiDraft:wifiDrafts[hardware.board],
    onWifiChange:draft=>setWifiDrafts(previous=>({...previous,[hardware.board]:draft})),
  };
  function showFlash() {
    stop(); setError('');
    if (pane === 'station') {setFlashSource(false); return;}
    setInlineFlash(true);
    requestAnimationFrame(()=>flashArea.current?.scrollIntoView({block:'start'}));
  }
  const codeEditor = <MotionEditor source={codeDraft} edit={edit} apply={apply} plan={plan} segments={segments} activeIndex={activeIndex}
    seek={seek} disabled={flashing} onFirmware={()=>changePane('firmware')} onPreview={restartPreview}
    station={pane === 'station'} onFlash={showFlash} expanded={inlineFlash} onCollapse={()=>setInlineFlash(false)}/>;

  return <div className="motion-layout motion-studio">
    <section className="motion-left">
      <div className="section-heading"><h1>{t('动作预览')}</h1>
        <span>{t('第 {0} 步，共 {1} 步',activeIndex+1,segments.length)}<b>{t(describeMotionStep(active).label)}</b></span>
      </div>
      <div className="motion-scene">{scene(wheelPose(segments, elapsed))}
        <span className="motion-simulation">{t('动作模拟 · 位移按比例缩放')}</span>
      </div>
      <div className="transport"><button className="primary" onClick={preview} disabled={!duration}>{playing ? <Pause /> : <Play />}{playing ? t("暂停预览") : t("播放预览")}</button><button className="button icon" aria-label={t("回到起点")} onClick={() => { stop(); setElapsed(0); }}><ArrowsClockwise /></button><span className="time mono">{(elapsed / 1000).toFixed(2)} / {(duration / 1000).toFixed(2)} s</span></div>
      <MotionFrames showImages={!nativeCad} segments={segments} active={activeIndex} seek={time=>{
        seek(time);
        if(pane==='station' && !flashing)setFlashSource(true);
      }}/>
      <Timeline segments={segments} duration={duration} elapsed={elapsed} seek={seek} />
      <div className="wheel-readout"><span><i className="dot blue"/>{t("左轮") + " "}<b>{Math.round(active.left * 100)}%</b></span><span><i className="dot jade"/>{t("右轮") + " "}<b>{Math.round(active.right * 100)}%</b></span><span>{t("指令值")}</span></div>
    </section>
    <section className="motion-right">
      <nav className="local-tabs motion-tabs" aria-label={t("控制工具")}>{[['actions','动作编排'],['assembly','组装接线'],['station','编译烧录'],['firmware','控制源码']].map(([id, title]) => <button key={id} disabled={flashing} className={pane === id ? 'active' : ''} aria-pressed={pane === id} onClick={() => changePane(id)}>{t(title)}</button>)}</nav>
      {pane === 'assembly' && <WorkshopGuide onBuild={() => {
        changeHardware(mosaicoV4Hardware(hardware));
        changePane('station');
      }}/>}
      {pane === 'station' && <>
        <div className="motion-staged">
          <strong>{t('当前动作')}</strong><span>{t('{0} 步',segments.length)} · {(duration / 1000).toFixed(2)} s</span>
          <button className="text-button" disabled={flashing} aria-expanded={flashSource} onClick={() => setFlashSource(value=>!value)}>{t(flashSource?'收起源码':'查看与修改源码')}</button>
        </div>
        {flashSource && <div className="motion-staged-editor">{codeEditor}</div>}
        {dirty ? <p className="error motion-error">{t('请先校验并应用源码，再连接或烧录。')}</p> :
        <WorkshopStation source={codeDraft} hardware={hardware} onApply={apply} webFlash={webFlash}>
          <Hardware hardware={hardware} setHardware={changeHardware} station/>
        </WorkshopStation>}
      </>}
      {pane === 'actions' && <div className="panel-body motion-author">
        {codeEditor}
        {inlineFlash && <section className="motion-inline-flash" id="motion-inline-flash" ref={flashArea} aria-label={t('烧录当前动作')}>
          {dirty ? <p className="hint">{t('请先校验并应用源码，再连接或烧录。')}</p> :
            !duration ? <p className="hint">{t('请先添加至少一个有时长的动作。')}</p> :
            <WebFlash {...webFlash} inline/>}
        </section>}
        <div className="motion-prompt-title"><Sparkle size={18} weight="fill"/><h3>{t('描述你想要的动作')}</h3></div>
        <textarea className="intent" aria-label={t("动作需求")} rows={2} value={intent} maxLength={1400} onChange={event => {setIntentDraft(event.target.value); setCandidate(null);}} />
        <div className="chips">{examples.map(([title, value]) => <button key={title} className="chip" onClick={() => {setExample(value); setIntentDraft(null); setCandidate(null);}}>{t(title)}</button>)}</div>
        <button className="button" onClick={() => propose()} disabled={asking || !intent.trim() || dirty}><Sparkle />{t("生成动作草案")}</button>
        <details className="model-settings"><summary>{t("使用自选 AI 模型")}</summary><p className="hint">{t("使用支持 Chat Completions 与浏览器跨域访问的接口。点击生成后发送当前动作与描述，密钥只保存在当前页面内存。")}</p><label>{t("接口地址")}<input value={engine.endpoint} type="url" placeholder="https://…/v1/chat/completions" onChange={event => setEngine({...engine, endpoint: event.target.value})}/></label><label>{t("模型名")}<input value={engine.model} onChange={event => setEngine({...engine, model: event.target.value})}/></label><label>{t("API 密钥")}<input autoComplete="off" type="password" value={engine.apiKey} onChange={event => setEngine({...engine, apiKey: event.target.value})}/></label><button className="button" onClick={() => propose(true)} disabled={asking || !engine.endpoint || !engine.model || !intent.trim() || dirty}><Sparkle />{asking ? t("正在生成…") : t("用模型生成草案")}</button></details>
        {candidate && <section className="proposal" aria-label={t("动作草案")}><h3>{t("待应用动作")}</h3><StepTable steps={candidate} /><button className="primary" disabled={flashing} onClick={() => {apply(candidate);restartPreview(candidate);}}><Check />{t("应用并更新预览")}</button></section>}

      </div>}
      {pane === 'firmware' && <div className="panel-body"><h2>{t("ESP32 控制源码")}</h2><p className="hint">{t("当前动作程序与板卡设置生成 Arduino-ESP32 3.x 源码。可在这里编辑下载内容。")}</p><Hardware hardware={hardware} setHardware={changeHardware} />
        {firmwareError && <p className="error">{t(firmwareError)}</p>}
        <div className="editor-heading"><h3>ServoCar.ino</h3>{editFirmware !== null && <button className="text-button" onClick={() => setEditFirmware(null)}>{t("恢复生成版")}</button>}</div>
        <textarea ref={firmwareArea} className="editor firmware" aria-label={t("Arduino 源码编辑器")} spellCheck={false} rows={14} value={editFirmware ?? firmware} onChange={event => {setError(''); setEditFirmware(event.target.value);}} />
        <div className="button-row workshop-code-actions">
          <button className="button" disabled={!firmware} onClick={()=>{
            try {const next=readArduinoPlan(editFirmware ?? firmware, firmware);apply(next);restartPreview(next);}
            catch(cause) {showError(cause);}
          }}><Check/>{t('校验并预览动作表')}</button>
          <button className="primary" disabled={!firmware} onClick={()=>changePane('station')}>{t('进入编译烧录')}</button>
        </div>
        <button className="text-button motion-ino-download" disabled={!(editFirmware ?? firmware)} onClick={async () => {if(await allowExport())saveFile('ServoCar.ino', editFirmware ?? firmware, 'text/plain;charset=utf-8');}}><DownloadSimple />{t("下载 Arduino 源码")}</button><p className="hint">{t("可修改 PROGRAM 动作表并同步到预览和烧录。其他 C++ 修改请下载到 Arduino IDE 编译。")}</p>
      </div>}
      {error && <div className="error motion-error" role="alert"><WarningCircle />{t(error)}</div>}
    </section>
  </div>;
}

function BoardRunControls({status, armed, running, available, onConnect, onConfirm, onStart, onStop, onClose}) {
  const {t} = useLanguage();
  // Closing the result, editing the plan or switching tabs must end a test run.
  useEffect(() => () => { void onClose(); }, [onClose]);
  const ready = status === 'ready';
  return <div className="board-run">
    <div className="button-row">
      <button className="button" disabled={status === 'checking'} onClick={onConnect}>
        <Plugs size={17}/>{t(ready ? '断开串口' : status === 'checking' ? '正在核对固件…' : '选择 USB 串口')}
      </button>
      {ready && <>
        <button className="primary" disabled={running || !available || !armed} onClick={onStart}>
          <Play size={16}/>{t(running ? '运行中' : '运行板内程序')}
        </button>
        <button className="button danger" onClick={onStop}><Stop size={16} weight="fill"/>{t('立即停止')}</button>
      </>}
    </div>
    {ready && <label className="checkline">
      <input type="checkbox" disabled={!available} checked={armed} onChange={event=>event.target.checked ? onConfirm(true) : onStop()}/>
      {t('已检查接线、左右方向和停止中位，车轮架空')}
    </label>}
  </div>;
}

function StepTable({steps}) {
  const {t} = useLanguage();
  return <table className="step-table"><thead><tr><th>{t("步骤")}</th><th>{t("左轮")}</th><th>{t("右轮")}</th><th>{t("持续")}</th></tr></thead><tbody>{steps.map((item, index) => <tr key={index}><td>{index + 1}</td><td>{Math.round(item.left * 100)}%</td><td>{Math.round(item.right * 100)}%</td><td>{item.ms} ms</td></tr>)}</tbody></table>;
}

function Timeline({segments, duration, elapsed, seek}) {
  const {t} = useLanguage();
  const width = 600;
  const x = (time) => 14 + (width - 28) * time / (duration || 1);
  const y = (speed) => 53 - speed * 37;
  const line = (side) => segments.filter(step => step.ms).map((step, i) => `${i ? 'L' : 'M'}${x(step.start)} ${y(step[side])}H${x(step.end)}`).join(' ');
  return <div className="timeline"><svg viewBox={`0 0 ${width} 110`} preserveAspectRatio="none" aria-label={t("左右轮指令时间曲线")} role="img">
    {[16,53,90].map(pos => <line key={pos} x1="14" x2={width - 14} y1={pos} y2={pos} stroke="#dce3ef"/>)}
    {segments.filter(step => step.ms > 0).map(step => <line key={step.start} x1={x(step.start)} x2={x(step.start)} y1="14" y2="96" stroke="#e2e8f0" />)}
    <path d={line('left')} fill="none" stroke="#0057ff" strokeWidth="3"/><path d={line('right')} fill="none" stroke="#049887" strokeWidth="2" strokeDasharray="5 4"/>
    <line x1={x(elapsed)} x2={x(elapsed)} y1="8" y2="99" stroke="#101b2f"/>
  </svg><input type="range" aria-label={t("动作时间游标")} min="0" max={duration || 1} value={Math.min(elapsed, duration)} step="1" onChange={event => seek(Number(event.target.value))} /></div>;
}

function Hardware({hardware, setHardware, station = false}) {
  const {t} = useLanguage();
  const patch = (key, value) => setHardware({...hardware, [key]: value});
  return <details className="model-settings" open={station || undefined}><summary>{t("板卡与舵机校准")}</summary>
    <label>{t("板卡")}<select value={hardware.board} onChange={event => setHardware(event.target.value === 'esp32s3' ? xiaoS3Hardware(hardware) : {...hardware, board: event.target.value, leftPin: null, rightPin: null})}><option value="esp32c6">XIAO ESP32-C6</option><option value="esp32s3" disabled={station}>XIAO ESP32S3 · Arduino</option><option value="esp32s31">ESP32-S31</option></select></label>
    <div className="button-row">
      <button className="button" onClick={() => setHardware(mosaicoV4Hardware(hardware))}>{t("载入 C6 预设")}</button>
    </div>
    <p className="hint">{t("C6 预设按 J7 接左轮（D8 / GPIO19）、J8 接右轮（D9 / GPIO20），保留已填写的中位、方向和偏移。")}</p>
    {['left', 'right'].map((side, index) => <div key={side} className="hardware-grid"><b>{t(index ? "右舵机" : "左舵机")}</b><label>GPIO<input type="number" value={hardware[`${side}Pin`] ?? ''} onChange={event => patch(`${side}Pin`, event.target.value === '' ? null : Number(event.target.value))}/></label><label>{t("中位 µs")}<input type="number" value={hardware[`${side}Neutral`]} onChange={event => patch(`${side}Neutral`, Number(event.target.value))}/></label><label>{t("偏移 µs")}<input type="number" value={hardware[`${side}Span`]} onChange={event => patch(`${side}Span`, Number(event.target.value))}/></label><label>{t("方向")}<select value={hardware[`${side}Sign`]} onChange={event => patch(`${side}Sign`, Number(event.target.value))}><option value="1">{t("正向")}</option><option value="-1">{t("反向")}</option></select></label></div>)}
  </details>;
}
