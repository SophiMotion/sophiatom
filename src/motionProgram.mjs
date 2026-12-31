import {validatePlan, MAX_STEPS} from './control.mjs';
import {wifiCrc32, WIFI_RECORD_SIZE} from './wifiConfig.mjs';

export const MOTION_FORMAT = 'makerfire-motion-v1';
export const MOTION_OFFSET = 256;
const MAGIC = new TextEncoder().encode('MFMOVE01');
const HEADER_SIZE = 12;
const CRC_AT = HEADER_SIZE + MAX_STEPS * 4;

// The Wi-Fi header uses bytes 0..111. Each motion step occupies four bytes:
// two signed wheel percentages, followed by a little-endian duration in ms.
// A final stop is implicit even for an empty sequence.
export function encodeMotionProgram(plan) {
  const steps = validatePlan(plan).slice(0, -1);
  const data = new Uint8Array(CRC_AT + 4);
  const view = new DataView(data.buffer);
  data.set(MAGIC);
  data[8] = steps.length;
  steps.forEach(({left, right, ms}, index) => {
    const offset = HEADER_SIZE + index * 4;
    view.setInt8(offset, Math.round(left * 100));
    view.setInt8(offset + 1, Math.round(right * 100));
    view.setUint16(offset + 2, ms, true);
  });
  view.setUint32(CRC_AT, wifiCrc32(data.subarray(0, CRC_AT)), true);
  return data;
}

export function decodeMotionProgram(data) {
  if (!(data instanceof Uint8Array) || data.length !== CRC_AT + 4 ||
      !MAGIC.every((byte, i) => data[i] === byte) || data[8] > MAX_STEPS ||
      data[9] || data[10] || data[11]) throw Error('动作程序格式无效。');
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (wifiCrc32(data.subarray(0, CRC_AT)) !== view.getUint32(CRC_AT, true)) throw Error('动作程序校验失败。');
  const steps = Array.from({length:data[8]}, (_, index) => {
    const offset = HEADER_SIZE + index * 4;
    return {left: view.getInt8(offset) / 100, right: view.getInt8(offset + 1) / 100, ms: view.getUint16(offset + 2, true)};
  });
  return validatePlan([...steps, {left:0, right:0, ms:0}]);
}

export function writeMotionProgram(sector, plan) {
  if (sector.length !== WIFI_RECORD_SIZE) throw Error('动作配置分区长度无效。');
  const program = encodeMotionProgram(plan);
  sector.set(program, MOTION_OFFSET);
  return decodeMotionProgram(sector.subarray(MOTION_OFFSET, MOTION_OFFSET + program.length));
}
