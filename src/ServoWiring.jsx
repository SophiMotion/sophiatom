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
const adapterOutput = '5 V / 1–3 A (5–15 W)';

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

const ChargingLead = memo(function ChargingLead() {
  const {t} = useLanguage();
  const id = useId();
  const finish = name => `url(#${id}-${name})`;
  // The CHG 5V socket on USB1 ends at (310, 432) in the board photo.
  const cable = 'M338 662 C410 662 363 744 482 744 H825 Q950 744 950 619 V530';
  return <g className="wiring-charge">
    <defs>
      <linearGradient id={id+'-case'} x2="0" y2="1">
        <stop stopColor="#cdd8e4"/><stop offset=".1" stopColor="#fff"/>
        <stop offset=".68" stopColor="#f6f9fe"/><stop offset="1" stopColor="#c3cedb"/>
      </linearGradient>
      <linearGradient id={id+'-plug'}>
        <stop stopColor="#97aabc"/><stop offset=".25" stopColor="#fff"/>
        <stop offset=".72" stopColor="#f1f4f8"/><stop offset="1" stopColor="#aabaca"/>
      </linearGradient>
    </defs>
    <g fill="none" strokeLinecap="round">
      <path d={cable} stroke="#b3beca" strokeWidth="22" transform="translate(1 3)" opacity=".4"/>
      <path d={cable} stroke="#9da8b4" strokeWidth="19"/>
      <path d={cable} stroke="#dee3e9" strokeWidth="16"/>
      <path d={cable} stroke="#fafbfc" strokeWidth="10" transform="translate(-1 -2)"/>
    </g>
    <g fill={finish('case')} stroke="#a4adb9" strokeWidth="1.8">
      <rect x="335" y="647" width="28" height="28" rx="5"/>
      <rect x="291" y="637" width="57" height="48" rx="6"/>
      <image href={pictureUrl('workshop/usb-charger.png')} x="0" y="547" width="342" height="228"/>
    </g>
    <g stroke="#006b63" strokeWidth="4">
      <rect x="900" y="371" width="99" height="94" rx="14" fill="none" stroke="white" strokeWidth="9"/>
      <rect x="900" y="371" width="99" height="94" rx="14" fill="none"/>
      <rect x="936" y="520" width="28" height="37" rx="5" fill={finish('plug')} stroke="#a9b3bf" strokeWidth="2"/>
      <rect x="919" y="460" width="62" height="73" rx="8" fill={finish('plug')} stroke="#a4adb9" strokeWidth="2"/>
    </g>
    <g textAnchor="middle" fill="#06665f" fontWeight="700">
      <text x="1026" y="590" fontSize="32">Type-C</text>
      <rect x="394" y="570" width="501" height="137" rx="22" fill="#e1f7f1"/>
      <text x="644" y="620" fontSize="35" className="charge-label">{t('充电器推荐输出')}</text>
      <text x="644" y="679" fontSize="44" className="charge-output">{adapterOutput}</text>
    </g>
  </g>;
});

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
    <svg className="wiring-drawing" viewBox="0 0 1100 775" role="img"
      aria-label={`${header === 'J8' ? t('右轮舵机接 J8') : t('左轮舵机接 J7')} · Type-C ${t('充电器推荐输出')} ${adapterOutput}`}>
      <svg width="441" height="490" viewBox="0 0 441 490" overflow="hidden">
        <image href={pictureUrl('workshop/sg90.png')} width="957" height="490"/>
      </svg>
      <Carrier header={header}/>
      {wires.map((wire, index) => <Wire key={wire.code} wire={wire} index={index} pin={headers[header][index]}
        dim={!!selected && selected !== wire} onSelect={() => toggle(wire.code)}/>)}
      <g textAnchor="middle" fontSize="34" fontWeight="700" fill="#223859">
        <text x="240" y="541">{t('微型舵机')}</text>
        <text x="734" y="541">MOSAICO V6</text>
      </g>
      <ChargingLead/>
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
