/**
 * DÒNG THỜI GIAN DỰNG BÓ HOA + QUỸ ĐẠO CON BƯỚM.
 *
 * Mỗi hạt có một "thứ tự dựng" T ∈ [0, 1]. Hạt cất cánh lúc
 *     delay = BUILD_START + T · BUILD_SPAN
 * từ vị trí con bướm tại đúng thời điểm đó, rồi bay về chỗ của nó trên bó hoa.
 * Vì vậy trông như con bướm "rắc" hạt để vẽ nên bó hoa.
 *
 * Quỹ đạo bướm phải được tính GIỐNG HỆT nhau ở JS (để vẽ con bướm) và ở GLSL
 * (để mỗi hạt biết điểm xuất phát) → hằng số đặt chung một chỗ, chuỗi GLSL
 * được sinh từ chính các hằng số này.
 */
import { V3, set, smoothstep, mix } from './math';

export const BUILD_START = 0.45;
export const BUILD_SPAN = 4.6;
export const FLIGHT_MIN = 0.9;
export const FLIGHT_VAR = 0.55;
/** Thời điểm hạt cuối cùng đã về chỗ. */
export const BUILD_END = BUILD_START + BUILD_SPAN * 1.05 + FLIGHT_MIN + FLIGHT_VAR;

const K = {
  enterEnd: 1.0, // giây: bay từ ngoài màn hình vào quỹ đạo
  climbStart: 0.3,
  climbEnd: 4.9, // trong lúc dựng: bay xoắn ốc từ đáy lên ngọn
  lateStart: 5.2,
  lateEnd: 8.5, // sau khi dựng xong: lượn tự do
  angSpeed: 1.0, // rad/s quanh bó hoa
  rStart: 5.2,
  rOrbit: 1.95,
  yStart: -1.0,
  yEnd: 1.75,
};

/**
 * orbitX: co chiều ngang của vòng bay (màn hình dọc của điện thoại hẹp → bướm không bay ra ngoài),
 * orbitR: co bán kính vòng bay, lift: nâng độ cao khi lượn tự do (bay phía trên các tờ giấy hai bên).
 */
export function flightPath(t: number, out: V3, orbitX = 1, orbitR = 1, lift = 0): V3 {
  const enter = smoothstep(0, K.enterEnd, t);
  const climb = smoothstep(K.climbStart, K.climbEnd, t);
  const late = smoothstep(K.lateStart, K.lateEnd, t);
  const ang = Math.PI - t * K.angSpeed + 0.35 * Math.sin(t * 0.37);
  const rad = mix(K.rStart, K.rOrbit * orbitR, enter) + (0.16 * Math.sin(t * 1.3) + 0.25 * late * Math.sin(t * 0.41)) * orbitR;
  const y = mix(K.yStart, K.yEnd, climb) + 0.13 * Math.sin(t * 2.1) + (0.45 * Math.sin(t * 0.27) + lift) * late;
  return set(out, rad * Math.cos(ang) * mix(1, orbitX, enter), y, rad * Math.sin(ang));
}

const f = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));

/** Bản GLSL của flightPath — sinh từ cùng hằng số K. uOrbit = (orbitX, orbitR, lift). */
export const FLIGHT_GLSL = /* glsl */ `
uniform vec3 uOrbit;
vec3 flightPath(float t) {
  float enter = smoothstep(0.0, ${f(K.enterEnd)}, t);
  float climb = smoothstep(${f(K.climbStart)}, ${f(K.climbEnd)}, t);
  float late = smoothstep(${f(K.lateStart)}, ${f(K.lateEnd)}, t);
  float ang = 3.14159265 - t * ${f(K.angSpeed)} + 0.35 * sin(t * 0.37);
  float rad = mix(${f(K.rStart)}, ${f(K.rOrbit)} * uOrbit.y, enter) + (0.16 * sin(t * 1.3) + 0.25 * late * sin(t * 0.41)) * uOrbit.y;
  float y = mix(${f(K.yStart)}, ${f(K.yEnd)}, climb) + 0.13 * sin(t * 2.1) + (0.45 * sin(t * 0.27) + uOrbit.z) * late;
  return vec3(rad * cos(ang) * mix(1.0, uOrbit.x, enter), y, rad * sin(ang));
}
`;
