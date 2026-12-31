import {memo, useId, useState} from 'react';
import {HandPointing} from '@phosphor-icons/react';
import {useLanguage} from './i18n.jsx';
import {pictureUrl} from './project.mjs';

// Coordinates in the original 451 × 468 board image (USB connector at the bottom).
const headers = {
  J7: [[57, 157], [58, 181], [59, 205]],
  J8: [[54, 63], [55, 88], [56, 113]],
};
const boardX = 640, boardY = 26;

function Carrier({header}) {
  const clip = useId();
  const [[x, y]] = headers[header];
  return <g transform={`translate(${boardX} ${boardY})`}>
    <defs>
      <clipPath id={clip}>
        <path d="M19 27Q19 8 38 8L121 6V4H173V6L282 4V1H342V3L404 1Q424 1 425 20L426 65Q433 84 427 98L430 201L439 383Q439 401 420 404L351 407V431L271 434L268 412L214 415V427L174 429V466L154 467L153 430H131L127 420L52 423Q32 423 32 403Z"/>
      </clipPath>
    </defs>
    <image href={pictureUrl('workshop/mosaico-v6.png')} width="451" height="468" clipPath={`url(#${clip})`}/>
    <rect x={x - 18} y={y - 15} width="39" height="82" rx="8" fill="none" stroke="#fff" strokeWidth="4"/>
    <text x="-32" y={y - 19} textAnchor="end" fontSize="36" fontWeight="800" fill="#1847a4">{header}</text>
  </g>;
}

function Wire({index, wire, pin, dim, onSelect}) {
  const [x, y] = pin;
  const startX = 409 - index * 8;
  const startY = 260 + index * 16;
  const path = `M${startX} ${startY} C${494 + 16 * index} ${startY} ${463 + 25 * index} ${boardY + y} 610 ${boardY + y} H${boardX + x}`;
  return <g className="wiring-lead" opacity={dim ? .2 : 1} onClick={onSelect} aria-hidden="true">
    <g fill="none" strokeLinecap="round">
      <path d={path} stroke={wire.shade} strokeWidth="14"/>
      <path d={path} stroke={wire.color} strokeWidth="10"/>
      <path d={path} stroke="#fff" strokeOpacity=".35" strokeWidth="3" transform="translate(0 -2)"/>
      <path d={path} stroke="transparent" strokeWidth="22"/>
    </g>
    <circle cx={boardX + x} cy={boardY + y} r="8" fill={wire.color} stroke="#fff" strokeWidth="3"/>
  </g>;
}

function ServoWiring() {
  const {t} = useLanguage();
  const [header, setHeader] = useState('J7');
  const [active, setActive] = useState(null);
  const wires = [
    {code: 'GND', position: t('上方'), label: t('地线'), help: t('地线让舵机和主板共地。'), color: '#89523b', shade: '#502e22'},
    {code: '5V', position: t('中间'), label: t('电源线'), help: t('电源线接舵机接口的 5V。'), color: '#ed3840', shade: '#a11a24'},
    {code: 'SIG', position: t('下方'), label: t('信号线'), help: t('信号线告诉车轮怎么转。'), color: '#ff991e', shade: '#ce6a06'},
  ];
  const selected = wires.find(wire => wire.code === active);
  const toggle = code => setActive(code === active ? null : code);
  return <figure className="wiring-picture">
    <div className="wiring-wheels" role="group" aria-label={t('选择车轮')}>
      <button type="button" aria-pressed={header === 'J7'} onClick={() => setHeader('J7')}>{t('左轮')} · J7</button>
      <button type="button" aria-pressed={header === 'J8'} onClick={() => setHeader('J8')}>{t('右轮')} · J8</button>
    </div>
    <svg className="wiring-drawing" viewBox="0 0 1100 570" role="img"
      aria-label={header === 'J8' ? t('右轮舵机接 J8') : t('左轮舵机接 J7')}>
      <svg width="441" height="490" viewBox="0 0 441 490" overflow="hidden">
        <image href={pictureUrl('workshop/sg90.png')} width="957" height="490"/>
      </svg>
      <Carrier header={header}/>
      {wires.map((wire, index) => <Wire key={wire.code} wire={wire} index={index} pin={headers[header][index]}
        dim={!!selected && selected !== wire} onSelect={() => toggle(wire.code)}/>)}
      <g textAnchor="middle" fontSize="34" fontWeight="700" fill="#223859">
        <text x="240" y="541">{t('微型舵机')}</text>
        <text x="865" y="541">MOSAICO V6</text>
      </g>
    </svg>
    <div className="wiring-keys" role="group" aria-label={t('舵机的三根线')}>
      {wires.map(({code, label, color, shade, position}) => <button key={code} type="button"
        aria-pressed={active === code} onClick={() => toggle(code)}>
        <strong><i aria-hidden="true" style={{background: color, borderColor: shade}}/>{label}</strong>
        <span>{position} · {code}</span>
      </button>)}
    </div>
    <figcaption aria-live="polite" aria-atomic="true">
      {!selected && <HandPointing size={19} aria-hidden="true"/>}
      <span>{selected ? selected.help : t('点一根线，看看它的作用。')}</span>
    </figcaption>
  </figure>;
}

export default memo(ServoWiring);
