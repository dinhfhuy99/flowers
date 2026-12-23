/**
 * SHADER (GLSL) — chạy trên GPU cho từng hạt.
 *
 * Vertex shader của bó hoa làm 3 việc:
 *   1. LẮP RÁP: hạt xuất phát từ con bướm (flightPath(delay)), bay theo đường cong Bézier
 *      về vị trí đích, có nhiễu rung nhẹ khi đang bay.
 *   2. CHIẾU SÁNG từng hạt: khuếch tán "bọc" (wrap — cánh hoa mỏng cho ánh sáng xuyên),
 *      ánh sáng bầu trời/mặt đất (hemisphere), viền sáng ở góc xiên (fresnel), bóng lụa cho nơ.
 *   3. KÍCH THƯỚC: hạt xa nhỏ, gần to (chia cho độ sâu), có loé sáng lấp lánh ngẫu nhiên.
 * Fragment shader vẽ mỗi hạt thành đốm tròn có lõi sáng hơn viền → cảm giác hạt phát sáng;
 * phần "glow" lan ra xung quanh do hậu kỳ bloom đảm nhận.
 */
import { FLIGHT_GLSL, FLIGHT_MIN, FLIGHT_VAR } from './timeline';

const f = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));

/**
 * Hình TRÁI TIM cho mỗi hạt: hàm khoảng cách có dấu (SDF, công thức của Inigo Quilez).
 * Âm = bên trong trái tim. Sprite của điểm luôn quay về camera nên trái tim luôn đứng thẳng.
 */
const HEART_GLSL = /* glsl */ `
float dot2(vec2 v) { return dot(v, v); }
float sdHeart(vec2 p) {
  p.x = abs(p.x);
  if (p.y + p.x > 1.0) return sqrt(dot2(p - vec2(0.25, 0.75))) - 0.35355339;
  return sqrt(min(dot2(p - vec2(0.0, 1.0)), dot2(p - 0.5 * max(p.x + p.y, 0.0)))) * sign(p.x - p.y);
}
// gl_PointCoord (0..1, trục y hướng xuống) → toạ độ trái tim (đỉnh nhọn ở dưới, cao ~1.1)
vec2 heartCoord(vec2 pc) {
  return vec2((pc.x - 0.5) * 1.25, (0.5 - pc.y) * 1.25 + 0.552);
}
`;

export const bouquetVertex = /* glsl */ `
uniform float uTime;
uniform float uSizeScale;
uniform float uPointScale;
uniform float uMaxPoint;
uniform vec3 uLightDir;
uniform float uExposure;
uniform float uSparkle;
uniform float uDim;
// thang đo để giải nén dữ liệu hạt (xem cloud.ts — mỗi hạt chỉ 20 byte)
uniform float uPosScale;
uniform float uSizeMax;
uniform float uDelayScale;

attribute vec3 aNormal;
attribute vec3 aColor;
attribute float aSize;
attribute float aDelay;
attribute vec3 aScatter;
attribute float aRand;
attribute float aMat;

varying vec3 vColor;
varying float vPx;

${FLIGHT_GLSL}

void main() {
  float delay = aDelay * uDelayScale;
  // Hạt chưa tới lượt bay: đẩy ra ngoài vùng nhìn. (Không dùng gl_PointSize = 0 vì nhiều GPU
  // ép kích thước tối thiểu 1px → hàng trăm nghìn hạt "đang chờ" vẫn hiện thành chấm.)
  if (uTime < delay) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }

  // ---- 1. lắp ráp ----
  float flight = ${f(FLIGHT_MIN)} + ${f(FLIGHT_VAR)} * aRand;
  float p = clamp((uTime - delay) / flight, 0.0, 1.0);
  float e = 1.0 - pow(1.0 - p, 3.0);

  vec3 target = position * uPosScale;
  float sway = smoothstep(0.7, 2.0, target.y);
  target.x += sway * 0.005 * sin(uTime * 0.9 + target.y * 2.1 + target.z * 1.3);
  target.z += sway * 0.005 * cos(uTime * 0.75 + target.x * 1.7);

  vec3 scatter = aScatter * 3.0;
  vec3 start = flightPath(delay) + scatter * 0.07;
  vec3 outward = normalize(vec3(target.x, 0.0, target.z) + vec3(1e-4, 0.0, 0.0));
  vec3 ctrl = mix(start, target, 0.5) + outward * 0.35 + vec3(0.0, 0.3, 0.0) + scatter.zxy * 0.1;
  vec3 pos = mix(mix(start, ctrl, e), mix(ctrl, target, e), e);
  pos += (1.0 - e) * 0.04 * vec3(sin(uTime * 7.0 + aRand * 40.0), cos(uTime * 6.0 + aRand * 31.0), sin(uTime * 5.0 + aRand * 17.0));

  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;

  // ---- 3. kích thước + lấp lánh ----
  float tw = uSparkle * step(0.965, aRand) * pow(max(sin(uTime * (0.6 + aRand * 1.7) + aRand * 91.0), 0.0), 18.0);
  float px = aSize * uSizeMax * uPointScale * uSizeScale / max(-mv.z, 0.05);
  px *= mix(0.55, 1.0, e) * (1.0 + 0.3 * tw);
  vPx = px;
  gl_PointSize = min(px, uMaxPoint);

  // ---- 2. chiếu sáng ----
  vec3 base = pow(aColor, vec3(2.2));
  vec3 n = normalize(normalMatrix * aNormal);
  vec3 v = normalize(-mv.xyz);
  float facing = dot(n, v);
  float back = 1.0 - step(0.0, facing);
  n = facing < 0.0 ? -n : n;
  vec3 L = normalize((viewMatrix * vec4(uLightDir, 0.0)).xyz);
  vec3 nW = (vec4(n, 0.0) * viewMatrix).xyz;

  float isLeaf = step(0.5, aMat) * step(aMat, 1.5);
  float isPaper = step(1.5, aMat) * step(aMat, 2.5);
  float isSatin = step(2.5, aMat) * step(aMat, 3.5);
  float isNet = step(3.5, aMat) * step(aMat, 4.5);

  float wrapK = mix(0.6, 0.35, isLeaf + isSatin);
  float diff = clamp((dot(n, L) + wrapK) / (1.0 + wrapK), 0.0, 1.0);
  vec3 ambient = mix(vec3(0.13, 0.11, 0.14), vec3(0.36, 0.36, 0.4), 0.5 + 0.5 * nW.y);
  vec3 col = base * (ambient + vec3(0.92, 0.88, 0.84) * diff);
  float fres = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 3.0);
  col += base * fres * 0.22;
  vec3 h = normalize(L + v);
  col += vec3(1.0, 0.97, 0.95) * pow(max(dot(n, h), 0.0), mix(18.0, 42.0, isSatin)) * (0.03 + 0.3 * isSatin + 0.06 * isLeaf);
  // giấy trắng mờ tán xạ ánh sáng nhiều → bù sáng vùng khuất để không bị xám
  col += base * 0.1 * isPaper;
  col *= 1.0 - 0.1 * back * isPaper;
  // voan: sợi lưới mảnh, gần như sáng đều mọi hướng
  col = mix(col, base * (0.42 + 0.4 * diff), isNet);
  // uDim < 1 khi chân dung đang hiện: bó hoa tối nhẹ như đèn sân khấu rọi vào ảnh
  col *= uExposure * uDim * (1.0 + 1.3 * tw);

  // khi đang bay: bụi sáng hồng trắng
  col = mix(vec3(1.05, 0.82, 0.95), col, smoothstep(0.6, 1.0, p));
  vColor = col;
}
`;

/**
 * Hạt của bó hoa và tấm ảnh: mỗi hạt là một TRÁI TIM rất nhỏ.
 * Hạt chỉ còn 1–2 px thì vẽ chấm tròn (tim vài pixel không ra hình, lại làm mặt hoa bị thưa).
 */
export const bouquetFragment = /* glsl */ `
varying vec3 vColor;
varying float vPx;
${HEART_GLSL}
void main() {
  vec2 pc = gl_PointCoord;
  float disc = 1.0 - smoothstep(0.65, 1.0, length(pc - 0.5) * 2.0);
  vec2 hp = heartCoord(pc);
  float d = sdHeart(hp);
  float heart = clamp(0.5 - d * max(vPx, 1.0) / 1.3, 0.0, 1.0);
  float k = smoothstep(1.8, 3.6, vPx); // 0 = hạt tí hon (chấm tròn), 1 = đủ lớn để ra hình trái tim
  float a = mix(disc, heart, k);
  if (a < 0.03) discard;
  // tô khối như icon: lõi sáng hơn mép, chấm bóng nhỏ ở thuỳ trái khi hạt đủ lớn
  float inner = smoothstep(0.0, 0.2, -d);
  vec3 col = vColor * mix(1.0, 0.84 + 0.26 * inner, k);
  float hl = (1.0 - smoothstep(0.0, 0.13, length(hp - vec2(-0.22, 0.84)))) * smoothstep(7.0, 14.0, vPx);
  col += (vColor * 0.45 + 0.1) * hl;
  gl_FragColor = vec4(col, a);
}
`;

/**
 * Que cắm ảnh: tấm ảnh CỐ ĐỊNH trong bó hoa (xoay bó hoa thì ảnh xoay theo).
 * uProgress chạy 0 → 1 khi bấm "Xem ảnh" và 1 → 0 khi ẩn; mỗi hạt trễ theo aOrder
 * nên khuôn mặt hiện trước, viền sáng và que hiện sau cùng.
 * Nhìn từ phía sau thấy mặt lưng trắng của tấm ảnh (như sticker thật).
 */
export const portraitVertex = /* glsl */ `
uniform float uTime;
uniform float uProgress;
uniform float uSizeScale;
uniform float uMaxPoint;
uniform float uPointSize;
uniform float uBright;
uniform vec3 uCardNormal;

attribute vec3 aTarget;
attribute vec3 aColor;
attribute float aGlow;
attribute float aOrder;
attribute float aRand;

varying vec3 vColor;
varying float vPx;

void main() {
  float spread = 0.65;
  float local = clamp(uProgress * (1.0 + spread) - aOrder * spread, 0.0, 1.0);
  if (local <= 0.0) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }
  float e = local * local * (3.0 - 2.0 * local);

  vec3 start = position;
  vec3 ctrl = mix(start, aTarget, 0.5) + vec3((aRand - 0.5) * 0.6, 0.35, 0.35);
  vec3 pos = mix(mix(start, ctrl, e), mix(ctrl, aTarget, e), e);
  pos += (1.0 - e) * e * 0.12 * vec3(sin(uTime * 5.0 + aRand * 40.0), cos(uTime * 4.0 + aRand * 25.0), 0.0);

  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  float px = uPointSize * (1.0 + 0.25 * aGlow) * uSizeScale / max(-mv.z, 0.05);
  vPx = px;
  gl_PointSize = min(px * mix(0.5, 1.0, e), uMaxPoint);

  // mặt sau tấm ảnh: giấy trắng
  float front = step(0.0, dot(uCardNormal, cameraPosition - aTarget));
  vec3 photo = mix(vec3(0.78, 0.76, 0.78), pow(aColor, vec3(2.2)), max(front, aGlow));
  // viền sáng: cường độ > 1 để bloom toả quầng nhẹ, lấp lánh chạy dọc viền
  float shimmer = 0.85 + 0.15 * sin(uTime * 2.2 + aRand * 12.0);
  photo *= uBright * (1.0 + aGlow * 0.45 * shimmer);
  vColor = mix(vec3(1.0, 0.8, 0.92), photo, smoothstep(0.55, 1.0, local));
}
`;

export const butterflyVertex = /* glsl */ `
uniform float uFlap;
uniform float uSizeScale;
uniform float uMaxPoint;
uniform float uGlow;

attribute vec3 aColor;
attribute float aSize;
attribute float aSide;
attribute float aHind;

varying vec3 vColor;

void main() {
  vec3 p = position;
  if (abs(aSide) > 0.5) {
    float th = uFlap * (aHind > 0.5 ? 0.82 : 1.0) * aSide;
    float c = cos(th);
    float s = sin(th);
    p.xy = vec2(p.x * c - p.y * s, p.x * s + p.y * c);
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = min(aSize * uSizeScale / max(-mv.z, 0.05), uMaxPoint);
  vColor = pow(aColor, vec3(2.2)) * uGlow;
}
`;

export const glowFragment = /* glsl */ `
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = 1.0 - smoothstep(0.45, 1.0, d);
  if (a < 0.02) discard;
  gl_FragColor = vec4(vColor, a);
}
`;

/** Bụi lấp lánh con bướm để lại: tính vị trí theo tuổi hạt ngay trên GPU. */
export const trailVertex = /* glsl */ `
uniform float uTime;
uniform float uSizeScale;
uniform float uMaxPoint;

attribute float aBirth;
attribute float aLife;
attribute vec3 aVel;
attribute float aSeed;

varying vec3 vColor;
varying float vAlpha;

void main() {
  float age = uTime - aBirth;
  float k = age / aLife;
  float alive = step(0.0, age) * step(k, 1.0);
  if (alive < 0.5) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }
  vec3 p = position + aVel * age + vec3(0.0, -0.1, 0.0) * age * age;
  p.x += 0.025 * sin(age * 3.0 + aSeed * 20.0);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float size = mix(0.02, 0.006, k) * uSizeScale / max(-mv.z, 0.05);
  gl_PointSize = min(size, uMaxPoint) * alive;
  vAlpha = (1.0 - k) * (1.0 - k) * alive;
  vColor = mix(vec3(1.1, 0.6, 0.82), vec3(1.15, 1.02, 1.1), aSeed);
}
`;

/** Bụi sáng lơ lửng quanh bó hoa (không khí lung linh). */
export const dustVertex = /* glsl */ `
uniform float uTime;
uniform float uSizeScale;
uniform float uMaxPoint;
uniform float uDust;

attribute float aSeed;
attribute float aSpeed;

varying vec3 vColor;
varying float vAlpha;

void main() {
  float ang = uTime * aSpeed;
  float c = cos(ang);
  float s = sin(ang);
  vec3 p = vec3(position.x * c - position.z * s, position.y + 0.12 * sin(uTime * 0.3 + aSeed * 30.0), position.x * s + position.z * c);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float tw = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * (0.8 + aSeed * 2.0) + aSeed * 50.0), 3.0);
  gl_PointSize = min((0.012 + 0.012 * aSeed) * uSizeScale / max(-mv.z, 0.05), uMaxPoint);
  vAlpha = tw * uDust * 0.8;
  vColor = mix(vec3(1.0, 0.72, 0.9), vec3(0.68, 0.8, 1.1), aSeed);
}
`;

export const softFragment = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.0, 1.0, d));
  a *= a * vAlpha;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vColor, a);
}
`;
