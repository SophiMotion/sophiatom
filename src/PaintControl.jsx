import {useLanguage} from './i18n.jsx';

export default function PaintControl({title, label, colors, value, fallback, setValue}) {
  const {t} = useLanguage();
  return <div className="tire-color">
    {title && <h3>{title}</h3>}
    <div className="tire-swatches">
      {colors.map(([name, hex]) => <button type="button" key={hex} style={{'--swatch': hex}} title={t(name)} aria-label={t("{0}{1}", t(label), t(name))} aria-pressed={value === hex} onClick={() => setValue(hex)}/>)}
      <label title={t("自选颜色")}><input type="color" aria-label={t("自选{0}颜色", t(label).toLowerCase())} value={value ?? fallback} onChange={event => setValue(event.target.value)}/></label>
    </div>
    <button type="button" className="text-button" disabled={!value} onClick={() => setValue(null)}>{t("恢复默认{0}色", t(label).toLowerCase())}</button>
  </div>;
}
