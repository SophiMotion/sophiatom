import {useLanguage} from './i18n.jsx';
import {ArrowRight, Plugs, Stack} from '@phosphor-icons/react';
import {xiaoC6Hardware} from './control.mjs';
import ServoWiring from './ServoWiring.jsx';
import './servoWiring.css';

export default function WorkshopGuide({onBuild}) {
  const {t} = useLanguage();
  const preset = xiaoC6Hardware();
  return <div className="panel-body workshop-panel wiring-guide">
    <div className="wiring-title">
      <h2>{t("组装与接线")}</h2>
      <a href="#assembly"><Stack size={18}/>{t('查看装配动画')}</a>
    </div>
    <p className="wiring-power"><Plugs size={21} weight="bold" aria-hidden="true"/>{t('接线前，先拔掉 USB，断开电池。')}</p>
    <ServoWiring/>
    <p className="wiring-caption">{t('颜色只作示意，请老师对照实物确认插头方向。')}</p>
    <details className="wiring-notes">
      <summary>{t('装车与引脚核对')}</summary>
      <p>{t('图示为 MOSAICO V6，请按实物原理图核对程序预设。')}</p>
      <table className="workshop-table"><thead><tr><th>{t('接线')}</th><th>{t('C6 程序预设')}</th></tr></thead><tbody>
        <tr><td>{t('左轮')} · J7</td><td>XIAO D8 / GPIO{preset.leftPin}</td></tr>
        <tr><td>{t('右轮')} · J8</td><td>XIAO D9 / GPIO{preset.rightPin}</td></tr>
      </tbody></table>
      <ol>
        <li>{t("沿车头朝向标记左右。将两只 360° 连续旋转舵机固定到对应支架，装好两个驱动轮和两个随动轮。")}</li>
        <li>{t("用绝缘柱固定载板。")} {t("留出 USB、开关和插头空间，理线后手转四轮确认线束不会碰轮胎。")}</li>
        <li>{t("先断开电池。第一次编译烧录只接控制板 USB 数据线，联调时再接舵机电源并架空车轮。")}</li>
      </ol>
    </details>
    <button type="button" className="primary" onClick={() => onBuild()}>{t('使用 C6 预设并编译')}<ArrowRight size={16}/></button>
  </div>;
}

