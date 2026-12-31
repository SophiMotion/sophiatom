import {useEffect, useMemo, useRef, useState} from 'react';
import {ArrowUp, ArrowDown, ArrowBendUpLeft, ArrowBendUpRight, CaretUp, CaretDown, Check, CheckCircle, Clock, Code, Play, Trash, UploadSimple, WarningCircle} from '@phosphor-icons/react';
import {compileMotion, planText, validatePlan} from './control.mjs';
import {describeMotionStep} from './motionFrames.mjs';
import {useLanguage} from './i18n.jsx';

const actions = [
  ['前进',ArrowUp,.4,.4], ['后退',ArrowDown,-.4,-.4],
  ['左转',ArrowBendUpLeft,-.4,.4], ['右转',ArrowBendUpRight,.4,-.4], ['等待',Clock,0,0]
];

export default function MotionEditor({plan, segments, activeIndex, source, edit, apply, seek, onFirmware, onFlash, onPreview, disabled, station, expanded, onCollapse}) {
  const {t} = useLanguage();
  const [error, setError] = useState(null);
  const [verified, setVerified] = useState(false);
  const [scroll, setScroll] = useState(0);
  const editor = useRef(null);
  const list = useRef(null);
  const current = useMemo(() => planText(plan), [plan]);
  const dirty = current !== source;
  const line = dirty ? (error?.line || 1) - 1 : activeIndex * 2;
  const rowCount = dirty || !plan[activeIndex]?.ms ? 1 : 2;
  useEffect(() => {
    if (dirty && !error) return;
    const el = editor.current;
    const y = line * 23;
    if (y < el.scrollTop || y + 23 * rowCount + 20 > el.clientHeight + el.scrollTop) {
      el.scrollTop = Math.max(0, y - 46);
    }
    const strip = list.current;
    const selected = strip.querySelector('[aria-current="step"]');
    if (selected) {
      const view = strip.getBoundingClientRect(), item = selected.getBoundingClientRect();
      if (item.bottom > view.bottom) strip.scrollTop += item.bottom - view.bottom;
      if (item.top < view.top) strip.scrollTop -= view.top - item.top;
      if (item.right > view.right) strip.scrollLeft += item.right - view.right;
      if (item.left < view.left) strip.scrollLeft -= view.left - item.left;
    }
  },[line, rowCount, dirty, error]);
  useEffect(() => { setError(null); },[plan]);

  function update(next, index) {
    try {
      setVerified(false);
      const normalized = validatePlan(next);
      apply(normalized, Math.max(0, Math.min(index, normalized.length - 1)));
    } catch (cause) {setError(cause);}
  }
  function insert(left,right) {
    const next = plan.slice(), index = Math.min(activeIndex + 1, plan.length - 1);
    next.splice(index, 0, {left, right, ms:left === right && left !== 0 ? 1000 : 500});
    update(next, index);
  }
  function move(offset) {
    const next = plan.slice();
    const [step] = next.splice(activeIndex, 1);
    next.splice(activeIndex + offset, 0, step);
    update(next, activeIndex + offset);
  }
  function verify(run) {
    try {
      const next = compileMotion(source);
      setError(null);
      setVerified(true);
      if (dirty) apply(next);
      if (run) run(next);
    } catch (cause) {setError(cause);setVerified(false);}
  }
  const step = segments[activeIndex];
  return <section className="motion-editor">
    <header className="motion-edit-title">
      <h2>{t('动作编排')}</h2>
      <button type="button" className="text-button" disabled={disabled || dirty} onClick={onFirmware}><Code size={17}/>{t('查看 Arduino 源码')}</button>
    </header>
    <div className="motion-palette" role="group" aria-label={t('添加动作')}>
      {actions.map(([label,Icon,left,right])=><button key={label} disabled={disabled || dirty} onClick={()=>insert(left,right)}
        aria-label={t('添加{0}',t(label))}><Icon size={17} weight="bold"/>{t(label)}</button>)}
    </div>
    <div className="motion-columns">
      <div className="motion-list">
        <div className="motion-list-tools">
          <strong>{t('步骤')}</strong>
          <button title={t('上移')} aria-label={t('上移')} disabled={disabled || dirty || !activeIndex || !step.ms} onClick={()=>move(-1)}><CaretUp/></button>
          <button title={t('下移')} aria-label={t('下移')} disabled={disabled || dirty || activeIndex >= plan.length - 2} onClick={()=>move(1)}><CaretDown/></button>
          <button title={t('删除动作')} aria-label={t('删除动作')} disabled={disabled || dirty || !step.ms} onClick={()=>update(plan.filter((s,i)=>i!==activeIndex),activeIndex)}><Trash/></button>
        </div>
        <div ref={list} className="motion-blocks">
          {segments.map((item,i)=>{
            const {label,image}=describeMotionStep(item);
            return <button key={i} data-direction={image} aria-current={i===activeIndex?'step':undefined} disabled={disabled || dirty}
              onClick={()=>seek(item.start)}><span className="mono">{i+1}</span><b>{t(label)}</b><small>{item.ms ? item.ms/1000+' s' : ''}</small></button>;
          })}
        </div>
      </div>
      <div className="motion-source">
        <div className="motion-source-head"><span><Code size={16}/> {t('动作源码')}</span>
          {dirty ? <button onClick={()=>{edit(current);setError(null);}}>{t('撤销编辑')}</button> :
            <span><CheckCircle size={15}/>{t(verified ? '校验通过' : '已同步')}</span>}
        </div>
        <div className="motion-code-area">
          <pre aria-hidden="true" className="motion-lines" style={{transform:'translateY(-'+scroll+'px)'}}>{source.split('\n').map((_,i)=>i+1).join('\n')}</pre>
          <textarea className="editor" ref={editor} aria-label={t('动作代码编辑器')} disabled={disabled}
            spellCheck={false} autoCapitalize="off" autoComplete="off" wrap="off" value={source} maxLength={4000}
            style={{'--lineTop':(line*23+10)+'px','--lineEnd':((line+rowCount)*23+10)+'px','--lineColor':error?'#703d41':dirty?'transparent':'#25456c'}}
            onScroll={event=>setScroll(event.currentTarget.scrollTop)}
            onClick={event=>{
              if(dirty)return;
              const index = Math.floor((source.slice(0,event.target.selectionStart).split('\n').length-1)/2);
              if(segments[index])seek(segments[index].start);
            }}
            onChange={event=>{setError(null);setVerified(false);edit(event.target.value);}}/>
        </div>
      </div>
    </div>
    {error ? <div className="error motion-validation" role="alert"><WarningCircle size={17}/>{error.line && t('第 {0} 行',error.line)+' '}{t(error.message)}</div>
      : dirty ? <p className="hint">{t('源码已修改。校验通过后更新左侧预览和待烧录动作。')}</p> : null}
    <div className="motion-editor-buttons">
      <button className="button" disabled={disabled} onClick={()=>verify()}><Check size={17}/>{t('校验并应用代码')}</button>
      <button className="button" disabled={disabled} onClick={()=>verify(onPreview)}><Play size={16} weight="fill"/>{t('播放预览')}</button>
      {station ? <button className="primary" disabled={disabled} onClick={()=>verify(onFlash)}><Check size={17}/>{t('应用并收起')}</button> :
        <button className={expanded && !dirty ? 'button' : 'primary'} disabled={disabled} aria-expanded={expanded}
          aria-controls={expanded ? 'motion-inline-flash' : undefined} onClick={()=>expanded && !dirty ? onCollapse() : verify(onFlash)}>
          {expanded && !dirty ? <><CaretUp size={17}/>{t('收起烧录区')}</> : <><UploadSimple size={17}/>{t('烧录当前动作')}</>}
        </button>}
    </div>
  </section>;
}
