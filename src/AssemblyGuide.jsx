import {useEffect, useMemo, useRef, useState} from 'react';
import {ArrowCounterClockwise, CaretLeft, CaretRight, Check, Pause, Play} from '@phosphor-icons/react';
import {useLanguage} from './i18n.jsx';
import {assemblyFrame, assemblyPlaybackPosition, assemblyStepsFor, assemblyTimeline} from './assemblyGuide.mjs';
import './assemblyGuide.css';

const durationPerStep = 1700;

export default function AssemblyGuide({manifest, ready, scene}) {
  const {t} = useLanguage();
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const animation = useRef(0);
  const {steps, timeline} = useMemo(() => {
    const parts = manifest?.parts ?? [];
    const steps = assemblyStepsFor(parts);
    return {steps, timeline: assemblyTimeline(parts, steps)};
  }, [manifest]);
  const frame = useMemo(() => assemblyFrame(timeline, position), [timeline, position]);
  const stepCount = steps.length;
  const index = Math.max(0, Math.min(Math.floor(position), stepCount - 1));
  const step = steps[index];

  useEffect(() => () => cancelAnimationFrame(animation.current), []);

  function stop() {
    cancelAnimationFrame(animation.current);
    setPlaying(false);
  }

  function play(from, to) {
    cancelAnimationFrame(animation.current);
    setPosition(from);
    setPlaying(true);
    const start = performance.now();
    const tick = (now) => {
      const next = assemblyPlaybackPosition(from, to, now - start, durationPerStep);
      setPosition(next);
      if (next < to) animation.current = requestAnimationFrame(tick);
      else setPlaying(false);
    };
    animation.current = requestAnimationFrame(tick);
  }

  function moveTo(next) {
    const end = next === stepCount - 1 ? stepCount : next + .999;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      stop();
      setPosition(end);
    } else {
      play(next, end);
    }
  }

  function togglePlayback() {
    if (playing) stop();
    else play(position === stepCount ? 0 : position, stepCount);
  }

  const PlaybackIcon = playing ? Pause : position === stepCount ? ArrowCounterClockwise : Play;
  const playbackLabel = playing ? '暂停动画' : position === stepCount ? '重播动画' : '播放动画';
  return <div className="assembly-guide">
    <h1>{t('小车装配动画')}</h1>
    <div className="assembly-layout">
      <div className="assembly-preview">
        <div className="assembly-viewport">{scene(null, frame)}</div>
        <div className="assembly-controls">
          <div className="assembly-buttons">
            <button type="button" className="button icon" disabled={!ready || index === 0}
              aria-label={t('上一步')} title={t('上一步')} onClick={() => moveTo(index - 1)}>
              <CaretLeft size={17}/>
            </button>
            <button type="button" className="primary" disabled={!ready} onClick={togglePlayback}>
              <PlaybackIcon size={17}/>{t(playbackLabel)}
            </button>
            <button type="button" className="button icon" disabled={!ready || index === stepCount - 1}
              aria-label={t('下一步')} title={t('下一步')} onClick={() => moveTo(index + 1)}>
              <CaretRight size={17}/>
            </button>
          </div>
          <input type="range" min={0} max={stepCount} step={0.001} value={position} disabled={!ready}
            aria-label={t('装配进度')} aria-valuetext={t('第 {0} 步，共 {1} 步', index + 1, stepCount)}
            onChange={event => { stop(); setPosition(Number(event.target.value)); }}/>
        </div>
      </div>
      <section className="assembly-instructions" aria-label={t('装配步骤')}>
        <div className="assembly-current" aria-live="polite" aria-atomic="true">
          <p className="assembly-counter">{t('第 {0} 步，共 {1} 步', index + 1, stepCount)}</p>
          <h2>{t(step.title)}</h2>
          <p>{t(step.detail)}</p>
        </div>
        <ol className="assembly-steps">
          {steps.map(({title}, number) => <li key={title}>
            <button type="button" disabled={!ready} onClick={() => moveTo(number)}
              aria-current={number === index ? 'step' : undefined}>
              <span className="assembly-step-number" aria-hidden="true">
                {position >= number + 1 ? <Check size={14} weight="bold"/> : number + 1}
              </span>
              <span>{t(title)}</span>
            </button>
          </li>)}
        </ol>
      </section>
    </div>
  </div>;
}
