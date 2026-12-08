import {normalizeLanguage, translate} from './translations.mjs';

const english = {
  "教育版小车 · 热点遥控预览": "Maker Car · Hotspot Remote Preview",
  "让探索动起来。": "Get exploring.",
  "连接中": "Connecting",
  "小车遥控器": "Car remote",
  "按住行驶 · 松开即停": "Hold to drive · Release to stop",
  "启用控制": "Enable control",
  "正在连接小车，请稍候。": "Connecting to the car…",
  "方向控制": "Steering controls",
  "按住前进": "Hold to drive forward",
  "前进": "Forward",
  "按住左转": "Hold to turn left",
  "左转": "Left",
  "紧急停车并解除控制": "Emergency stop and disable control",
  "停止": "Stop",
  "解除控制": "Disable control",
  "按住右转": "Hold to turn right",
  "右转": "Right",
  "按住后退": "Hold to reverse",
  "后退": "Reverse",
  "行驶速度百分比": "Driving speed percentage",
  "行驶速度": "Driving speed",
  "慢速练习": "Low speed",
  "全速": "Full speed",
  "左轮": "Left wheel",
  "右轮": "Right wheel",
  "断线自动停车": "Stops on disconnect",
  "键盘": "Keyboard",
  " / 方向键控制，": " / arrow keys to drive,",
  "空格": "Space",
  " 停止": " to stop",
  "舵机校准": "Servo calibration",
  "首次使用请架空车轮，先以低速试转。停止时仍慢慢转动，可微调对应停止点；前进方向不对，可切换该轮反向。保存后需重新启用控制。": "Keep the wheels off the ground and test at low speed on first use. Adjust a wheel neutral point if it creeps at rest, or reverse the wheel if it spins the wrong way. Enable control again after saving.",
  "左轮停止点 / μs": "Left wheel neutral / μs",
  "右轮停止点 / μs": "Right wheel neutral / μs",
  "左轮反向": "Reverse left wheel",
  "右轮反向": "Reverse right wheel",
  "最大脉宽偏移 / μs": "Maximum pulse offset / μs",
  "保存校准并停车": "Save calibration and stop",
  "360° 舵机控制转速与方向，不能指定角度。不同舵机停止点有差异；必要时还需调整舵机自带的中位电位器。": "A 360° servo controls speed and direction. Each servo may have a different neutral point. Adjust its onboard trim potentiometer if needed.",
  "连接与接线": "Connection and wiring",
  "密码": "Password",
  "烧录前在 ESP-IDF 中设置": "Set in ESP-IDF before flashing",
  "控制地址": "Control address",
  "左轮信号": "Left wheel signal",
  "右轮信号": "Right wheel signal",
  "连接小车热点后打开控制地址；提示“无互联网”时选择保持连接。舵机使用 5V 电源，与 C6 共地，勿接 3.3V 供电脚。": "Open the control address after joining the car hotspot. Stay connected if prompted about internet access. Power the servos with 5 V and share ground with the C6. Keep the servos off the 3.3 V pin.",
  "教育版小车": "Maker Car",
  "小车已连接": "Car connected",
  "未连接": "Disconnected",
  "已启用 · 解除": "Enabled · Disable",
  " 秒失联停车": " s disconnect timeout",
  "控制已解除，请重新启用。": "Control was disabled. Enable it again to continue.",
  "已停止，重新启用后可继续。": "Stopped. Enable control to continue.",
  "连接中断，小车将自动停车。重连后请重新启用。": "Connection lost. The car will stop automatically. Enable control again after reconnecting.",
  "通信异常，已解除控制。请重新连接。": "Communication failed and control was disabled. Reconnect to continue.",
  "松开按键即可停车。": "Release to stop.",
  "已停车，按住方向键继续。": "Stopped. Hold a direction to continue.",
  "触控已中断，请重新启用。": "Touch was interrupted. Enable control again to continue.",
  "控制已启用，请按住方向键。": "Control enabled. Hold a direction to drive.",
  "未能启用，请重试。": "Could not enable control. Try again.",
  "启用失败，请检查连接。": "Could not enable control. Check the connection.",
  "校准已保存。请架空车轮，检查停止点。": "Calibration saved. Lift the wheels to check their neutral points.",
  "保存失败，请检查连接后重试。": "Could not save. Check the connection and try again.",
  "已连接。请先架空车轮，点击“启用控制”。": "Connected. Lift the wheels off the ground, then select Enable control.",
  "连接中断，小车将自动停车。": "Connection lost. The car will stop automatically.",
  "页面已离开，控制已解除。": "Control was disabled when you left the page."
};

// Translate only the bundled simulator. Edited or imported remote pages are user content.
const escapeRegex = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const stockLabels = new RegExp(Object.keys(english).sort((a, b) => b.length - a.length).map(escapeRegex).join('|'), 'g');

export function localizeStockRemote(document, language) {
  const locale = normalizeLanguage(language);
  if (locale === 'zh-CN') return document;
  return document.replace('<html lang="zh-CN">', `<html lang="${locale}">`)
    .replace(stockLabels, label => locale === 'en' ? english[label] : translate(locale, label));
}

