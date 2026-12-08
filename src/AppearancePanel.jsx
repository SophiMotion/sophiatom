import {PuzzlePiece} from '@phosphor-icons/react';
import {useLanguage} from './i18n.jsx';
import {makerPaintZones} from './makerAppearance.mjs';
import {bodyColors, modelAssetUrl, tireColors} from './project.mjs';
import PaintControl from './PaintControl.jsx';
import './appearancePanel.css';

export default function AppearancePanel({scene, colors, setColor, attachments, appearance, setAttachment}) {
  const {t} = useLanguage();
  return <main className="appearance-page">
    <h1>{t('外观与附件')}</h1>
    <div className="appearance-layout">
      <section className="scene-panel appearance-scene" aria-label={t('外观预览')}>
        {scene()}
      </section>
      <div className="appearance-controls">
        <section className="appearance-card" aria-labelledby="paint-colors">
          <h2 id="paint-colors">{t('涂装颜色')}</h2>
          {makerPaintZones.map(({id, label, fallback}) =>
            <PaintControl key={id} title={t(label)} label={t(label)}
              colors={id === 'wheels' ? tireColors : bodyColors} value={colors[id]}
              fallback={fallback} setValue={color => setColor(id, color)}/>)}
        </section>
        <section className="appearance-card accessory-card" aria-labelledby="accessory-attachments">
          <PuzzlePiece size={22} aria-hidden="true"/>
          <div>
            <h2 id="accessory-attachments">{t('附件安装')}</h2>
            {attachments.map(({id, part, description, downloadLabel, paintFallback, step, sha256}) => <div className="accessory-option" key={id}>
              <label className="mosaico-toggle">
                <span><b>{t(part.name)}</b><small>{t(description)}</small></span>
                <input type="checkbox" role="switch" aria-label={t(part.name)} checked={appearance[id]}
                  onChange={event => setAttachment(id, event.target.checked)}/>
              </label>
              <PaintControl label={t(part.name)} colors={bodyColors} value={colors[id]}
                fallback={paintFallback} setValue={color => setColor(id, color)}/>
              <a href={modelAssetUrl(step, sha256)} download={step}>{t(downloadLabel)}</a>
            </div>)}
          </div>
        </section>
      </div>
    </div>
  </main>;
}
