/**
 * BỐ CỤC BÓ HOA — "đăng ký" (register) theo ảnh mẫu 423×472 px.
 *
 * Ảnh mẫu được coi như được chụp từ CAMERA_HOME. Với mỗi thứ đo được trên ảnh
 * (tâm bông hoa, đỉnh tờ giấy, nút nơ...), ta bắn một TIA từ camera đi qua đúng pixel đó:
 *   • bông hoa  → giao với mặt vòm hoa (elipsoit)          → vị trí 3D + pháp tuyến
 *   • tờ giấy   → giao với mặt trụ bán kính ρ quanh bó hoa → đỉnh tờ giấy
 *   • nơ, đuôi  → giao với mặt phẳng z = const
 * Kích thước thật = bán kính(px) × khoảng cách tới camera ÷ tiêu cự(px).
 * Kết quả: nhìn từ góc mặc định, từng bông nằm đúng chỗ như ảnh; phía sau / hai bên
 * (ảnh không thấy) được lấp thêm hoa cùng phong cách để xoay 360° vẫn đầy đặn.
 */
import { CloudBuilder, type CloudData } from './cloud';
import { Rng } from './random';
import { Frame, type V3, vec, set, add, sub, scale, normalize, dot, cross, dist, mix, smoothstep, addScaled, DEG, TAU } from './math';
import * as PAL from './palette';
import { buildRose } from './shapes/rose';
import { buildCarnation } from './shapes/carnation';
import { buildPompom } from './shapes/pompom';
import { buildBud, buildFloretCluster } from './shapes/bud';
import { buildLeaf } from './shapes/leaf';
import { buildEucalyptus, buildSpike } from './shapes/sprigs';
import { buildSheet, buildSleeve, type SheetSpec } from './shapes/paper';
import { buildTulleSkirt, buildTulleLoop, type TulleLoopSpec } from './shapes/tulle';
import { buildRibbonBand, buildBowLoop, buildTail } from './shapes/ribbon';
import { sampleSurface } from './sampler';
import { MAT } from './cloud';

// ───────────────────────── Camera trùng góc chụp ─────────────────────────

export const PHOTO = { width: 423, height: 472 };

/** Ảnh chụp từ phía trước, cao hơn bó hoa một chút và chúc xuống ~11°. */
export const CAMERA_HOME = {
  position: vec(0, 1.75, 6.6),
  target: vec(0, 0.46, 0),
  fov: 26.4,
};

const FWD = normalize(vec(), sub(vec(), CAMERA_HOME.target, CAMERA_HOME.position));
const RIGHT = normalize(vec(), cross(vec(), FWD, vec(0, 1, 0)));
const UP = cross(vec(), RIGHT, FWD);
const TAN_HALF = Math.tan((CAMERA_HOME.fov * DEG) / 2);
const ASPECT = PHOTO.width / PHOTO.height;
/** tiêu cự tính bằng pixel của ảnh mẫu */
const FOCAL_PX = PHOTO.height / 2 / TAN_HALF;

/** Hướng tia từ camera đi qua pixel (px, py) của ảnh mẫu. */
export function photoRay(px: number, py: number): V3 {
  const nx = ((px - PHOTO.width / 2) / (PHOTO.width / 2)) * TAN_HALF * ASPECT;
  const ny = ((PHOTO.height / 2 - py) / (PHOTO.height / 2)) * TAN_HALF;
  const d = vec(FWD.x + RIGHT.x * nx + UP.x * ny, FWD.y + RIGHT.y * nx + UP.y * ny, FWD.z + RIGHT.z * nx + UP.z * ny);
  return normalize(d, d);
}

const depthOf = (p: V3) => dot(sub(vec(), p, CAMERA_HOME.position), FWD);

/** Điểm trên tia qua (px, py) có độ sâu (theo hướng nhìn) = depth. */
export function photoAtDepth(px: number, py: number, depth: number): V3 {
  const d = photoRay(px, py);
  return addScaled(vec(), CAMERA_HOME.position, d, depth / dot(d, FWD));
}

/** Giao của tia qua (px, py) với mặt phẳng z = const. */
export function photoOnPlaneZ(px: number, py: number, z: number): V3 {
  const d = photoRay(px, py);
  const o = CAMERA_HOME.position;
  return addScaled(vec(), o, d, (z - o.z) / d.z);
}

/** Đổi bán kính đo bằng pixel tại điểm p sang đơn vị thế giới. */
const pxToWorld = (rpx: number, p: V3) => (rpx * depthOf(p)) / FOCAL_PX;

// ───────────────────────── Vòm hoa (elipsoit) ─────────────────────────

const DOME_C = vec(-0.03, 1.06, 0);
const DOME_R = vec(0.86, 0.6, 0.82);

interface Hit {
  p: V3;
  n: V3;
}

function castDome(d: V3, k: number): Hit {
  const o = CAMERA_HOME.position;
  const rx = DOME_R.x * k;
  const ry = DOME_R.y * k;
  const rz = DOME_R.z * k;
  const ox = (o.x - DOME_C.x) / rx;
  const oy = (o.y - DOME_C.y) / ry;
  const oz = (o.z - DOME_C.z) / rz;
  const dx = d.x / rx;
  const dy = d.y / ry;
  const dz = d.z / rz;
  const a = dx * dx + dy * dy + dz * dz;
  const b = 2 * (ox * dx + oy * dy + oz * dz);
  const c = ox * ox + oy * oy + oz * oz - 1;
  const disc = b * b - 4 * a * c;
  const t = disc >= 0 ? (-b - Math.sqrt(disc)) / (2 * a) : -b / (2 * a);
  let qx = ox + t * dx;
  let qy = oy + t * dy;
  let qz = oz + t * dz;
  if (disc < 0) {
    // tia trượt qua vòm: lấy điểm gần nhất rồi chiếu lên mặt elipsoit
    const l = Math.hypot(qx, qy, qz);
    qx /= l;
    qy /= l;
    qz /= l;
  }
  return {
    p: vec(DOME_C.x + qx * rx, DOME_C.y + qy * ry, DOME_C.z + qz * rz),
    n: normalize(vec(), vec(qx / rx, qy / ry, qz / rz)),
  };
}

export const photoOnDome = (px: number, py: number, k = 1) => castDome(photoRay(px, py), k);

/** Giao của tia với mặt trụ đứng bán kính rho (far = phía sau bó hoa). */
function photoOnCylinder(px: number, py: number, rho: number, far: boolean): V3 {
  const o = CAMERA_HOME.position;
  const d = photoRay(px, py);
  const a = d.x * d.x + d.z * d.z;
  const b = 2 * (o.x * d.x + o.z * d.z);
  const c = o.x * o.x + o.z * o.z - rho * rho;
  const disc = b * b - 4 * a * c;
  const t = disc >= 0 ? (-b + (far ? 1 : -1) * Math.sqrt(disc)) / (2 * a) : -b / (2 * a);
  return addScaled(vec(), o, d, t);
}

/** Hướng trên mặt phẳng ảnh (0° = sang phải, 90° = lên trên) → vector thế giới. */
function screenDir(angleDeg: number): V3 {
  const a = angleDeg * DEG;
  return normalize(vec(), add(vec(), scale(vec(), RIGHT, Math.cos(a)), scale(vec(), UP, Math.sin(a))));
}

// ───────────────────────── Dữ liệu đo trên ảnh ─────────────────────────

type Kind = 'pink' | 'blush' | 'bud' | 'cream' | 'ivory' | 'lisianthus' | 'carnation' | 'pomMagenta' | 'pomMauve';

/** [loại, tâm x, tâm y, bán kính] (pixel trên ảnh mẫu) */
const PHOTO_FLOWERS: Array<[Kind, number, number, number]> = [
  ['pink', 190, 113, 27],
  ['blush', 140, 110, 22],
  ['pink', 150, 150, 24],
  ['pink', 192, 152, 23],
  ['pink', 283, 108, 18],
  ['pink', 321, 122, 22],
  ['pink', 305, 177, 22],
  ['pink', 283, 220, 20],
  ['pink', 250, 190, 22],
  ['pink', 213, 218, 26],
  ['pink', 155, 200, 22],
  ['bud', 185, 58, 12],
  ['cream', 92, 132, 20],
  ['ivory', 100, 182, 22],
  ['lisianthus', 230, 202, 13],
  ['carnation', 245, 118, 21],
  ['carnation', 290, 147, 19],
  ['pomMagenta', 232, 152, 28],
  ['pomMauve', 255, 83, 23],
];

/** Nụ cát tường xanh chanh: [x, y, dài px, hướng trên ảnh (độ)] */
const PHOTO_BUDS: Array<[number, number, number, number]> = [
  [100, 86, 24, 95],
  [170, 72, 26, 112],
  [70, 152, 22, 170],
  [333, 210, 20, 15],
  [115, 205, 20, 205],
];

/** Bông dài tím: [bảng màu, gốc x, gốc y, ngọn x, ngọn y] */
const PHOTO_SPIKES: Array<[PAL.SpikePalette, number, number, number, number]> = [
  [PAL.SPIKE_INDIGO, 215, 142, 232, 76],
  [PAL.SPIKE_VIOLET, 316, 182, 368, 126],
];

/** Cành bạch đàn: [gốc x, gốc y, ngọn x, ngọn y] */
const PHOTO_EUCALYPTUS: Array<[number, number, number, number]> = [
  [120, 118, 93, 44],
  [230, 100, 217, 54],
  [276, 128, 302, 58],
  [304, 114, 354, 70],
  [94, 152, 52, 134],
  [116, 170, 86, 160],
];

/** Lá ô liu lộ ra giữa các bông: [x, y, dài px, hướng (độ)] */
const PHOTO_LEAVES: Array<[number, number, number, number]> = [
  [242, 232, 22, -80],
  [104, 160, 22, 160],
  [128, 170, 18, -120],
  [268, 238, 18, -30],
  [205, 96, 16, 100],
];

/**
 * Tờ giấy: [đỉnh x, đỉnh y, bán kính ρ, 'far' = phía sau | 'near' = phía trước, bề rộng, cắt xéo, độ phình]
 * Tờ phía sau phình mạnh để ôm vòng ngoài vòm hoa; tờ hai bên và cổ áo dựng thẳng hơn
 * để phần dưới thu dần về cổ như hình nón (đúng như ảnh).
 */
//                                     x    y    ρ     phía   rộng  xéo   phình xoay-mặt
const PHOTO_SHEETS: Array<[number, number, number, 'near' | 'far', number, number, number, number]> = [
  [250, 32, 1.0, 'far', 0.95, 0.08, 0.32, 0.1],
  [178, 30, 0.98, 'far', 0.9, -0.1, 0.32, 0.1],
  [110, 40, 1.1, 'far', 0.9, -0.24, 0.3, 0.25],
  [325, 24, 1.15, 'far', 0.9, 0.12, 0.3, 0.25],
  [388, 40, 1.32, 'far', 0.88, -0.34, 0.24, 0.45],
  [38, 64, 1.38, 'far', 0.85, 0.3, 0.24, 0.45],
  [412, 112, 1.42, 'near', 0.84, 0.24, 0.12, 0.7],
  [20, 140, 1.42, 'near', 0.84, -0.22, 0.12, 0.7],
  [392, 196, 1.3, 'near', 0.78, 0.2, 0.08, 0.6],
  [30, 208, 1.3, 'near', 0.78, -0.2, 0.08, 0.6],
  // cổ áo giấy phía trước: nằm sau/dưới các bông hồng hàng dưới cùng
  [338, 250, 0.9, 'near', 0.7, 0.12, 0.04, 0.3],
  [282, 266, 0.74, 'near', 0.66, 0.06, 0.03, 0],
  [213, 270, 0.7, 'near', 0.7, 0, 0.03, 0],
  [146, 266, 0.74, 'near', 0.66, -0.06, 0.03, 0],
  [90, 250, 0.9, 'near', 0.7, -0.12, 0.04, 0.3],
];

/** Voan: các "bồng" lưới quanh cổ (đo theo vị trí trong ảnh). */
const TULLE_LOOPS: TulleLoopSpec[] = [
  { phi: 172, elev: 8, length: 0.72, depth: 0.3, width: 0.42, y: 0.12 },
  { phi: 110, elev: 20, length: 0.3, depth: 0.22, width: 0.16, y: 0.08 },
  { phi: 5, elev: -38, length: 0.7, depth: 0.3, width: 0.42, y: 0 },
  { phi: 60, elev: -20, length: 0.45, depth: 0.22, width: 0.3, y: -0.02 },
  { phi: -50, elev: 12, length: 0.6, depth: 0.3, width: 0.4, y: 0.1 },
  { phi: -130, elev: 12, length: 0.6, depth: 0.3, width: 0.4, y: 0.1 },
];

/** Hoa trong ảnh trông to hơn mô hình một chút vì cánh ngoài rủ và bị lá che → bù tỉ lệ. */
const FLOWER_SCALE = 1.2;

// ───────────────────────── Dựng ─────────────────────────

interface Head {
  kind: Kind;
  p: V3;
  axis: V3;
  /** bán kính nhìn thấy (world) */
  r: number;
}

const ROSE_PALETTE: Partial<Record<Kind, PAL.FlowerPalette>> = {
  pink: PAL.ROSE_PINK,
  blush: PAL.ROSE_BLUSH,
  bud: PAL.ROSE_BLUSH,
  cream: PAL.ROSE_CREAM,
  ivory: PAL.ROSE_IVORY,
  lisianthus: PAL.LISIANTHUS_GREEN,
};

function buildHead(b: CloudBuilder, h: Head, spacing: number, rng: Rng): void {
  const spin = rng.next() * TAU;
  const inset = (s: number, k: number) => addScaled(vec(), h.p, h.axis, -k * s);
  switch (h.kind) {
    case 'pomMagenta':
    case 'pomMauve': {
      const s = h.r;
      buildPompom(b, {
        frame: Frame.fromAxis(inset(s, 0.35), h.axis, spin, s),
        palette: h.kind === 'pomMagenta' ? PAL.POM_MAGENTA : PAL.POM_MAUVE,
        spacing,
        rng,
        petals: Math.round(240 * Math.min(1.5, (s / 0.18) ** 2)),
      });
      return;
    }
    case 'carnation': {
      const s = h.r / 0.85;
      buildCarnation(b, { frame: Frame.fromAxis(inset(s, 0.2), h.axis, spin, s), palette: PAL.CARNATION_PEACH, spacing, rng });
      return;
    }
    default: {
      const s = h.r / 0.82;
      const isBud = h.kind === 'bud';
      const isLis = h.kind === 'lisianthus';
      buildRose(b, {
        frame: Frame.fromAxis(inset(s, isBud ? 0.1 : 0.22), h.axis, spin, s),
        palette: ROSE_PALETTE[h.kind] ?? PAL.ROSE_PINK,
        spacing,
        rng,
        petals: isLis ? 2.4 : rng.range(3.4, 3.8),
        open: isBud ? 1.2 * Math.PI : isLis ? -0.5 * Math.PI : -rng.range(0.9, 1.3) * Math.PI,
        height: isLis ? 0.75 : rng.range(0.8, 0.9),
        curl: isBud ? 0.02 : rng.range(0.1, 0.2),
      });
    }
  }
}

interface Candidate {
  p: V3;
  n: V3;
  /** mức camera mặc định nhìn thấy điểm này (dot(pháp tuyến, hướng về camera)) */
  facing: number;
}

/** Các điểm ứng viên phân bố đều trên vòm hoa (xoắn Fibonacci), xáo trộn ngẫu nhiên theo seed. */
function domeCandidates(rng: Rng, N: number): Candidate[] {
  const golden = Math.PI * (3 - Math.sqrt(5));
  const out: Candidate[] = [];
  const toCam = vec();
  for (let i = 0; i < N; i++) {
    const y = 1 - (2 * (i + 0.5)) / N;
    const r = Math.sqrt(1 - y * y);
    const q = vec(r * Math.cos(i * golden), y, r * Math.sin(i * golden));
    const back = Math.max(0, -q.z);
    if (Math.acos(y) > mix(108, 66, back) * DEG) continue; // phía sau: giấy dựng cao che phần dưới
    const p = vec(DOME_C.x + q.x * DOME_R.x, DOME_C.y + q.y * DOME_R.y, DOME_C.z + q.z * DOME_R.z);
    const n = normalize(vec(), vec(q.x / DOME_R.x, q.y / DOME_R.y, q.z / DOME_R.z));
    normalize(toCam, sub(toCam, CAMERA_HOME.position, p));
    out.push({ p, n, facing: dot(n, toCam) });
  }
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const overlaps = (p: V3, r: number, list: Head[], k: number) => list.some((h) => dist(h.p, p) < (h.r + r) * k);

/** Lấp hoa cho phía sau / hai bên (phần ảnh không nhìn thấy). */
function fillHidden(rng: Rng, taken: Head[]): Head[] {
  const out: Head[] = [];
  for (const c of domeCandidates(rng, 1600)) {
    if (c.facing > 0.12) continue; // vùng camera thấy → đã dựng theo ảnh
    const rr = rng.range(0.15, 0.19);
    if (overlaps(c.p, rr, taken, 0.9) || overlaps(c.p, rr, out, 0.9)) continue;
    const pick = rng.next();
    const kind: Kind = pick < 0.6 ? 'pink' : pick < 0.74 ? 'carnation' : pick < 0.84 ? 'blush' : pick < 0.93 ? 'cream' : 'ivory';
    out.push({ kind, p: c.p, axis: normalize(vec(), add(vec(), c.n, vec(0, 0.25, 0))), r: rr });
  }
  return out;
}

/**
 * Rải thêm hoa NGẪU NHIÊN vào mọi khe hở còn lại trên vòm (cả mặt trước) cho bó hoa dày hơn.
 * Mặt trước dùng bông nhỏ hơn và chỉ các loài có trong ảnh; phía sau cho thêm vài bông pingpong nhỏ.
 */
function fillGaps(rng: Rng, taken: Head[]): Head[] {
  const out: Head[] = [];
  const toCam = vec();
  for (const c of domeCandidates(rng, 2600)) {
    const front = c.facing > 0.12;
    const rr = front ? rng.range(0.1, 0.135) : rng.range(0.11, 0.16);
    if (overlaps(c.p, rr, taken, 0.84) || overlaps(c.p, rr, out, 0.84)) continue;
    const pick = rng.next();
    let kind: Kind;
    if (front) kind = pick < 0.5 ? 'pink' : pick < 0.7 ? 'blush' : pick < 0.88 ? 'carnation' : 'cream';
    else kind = pick < 0.42 ? 'pink' : pick < 0.6 ? 'carnation' : pick < 0.74 ? 'blush' : pick < 0.84 ? 'cream' : pick < 0.92 ? 'pomMauve' : 'pomMagenta';
    normalize(toCam, sub(toCam, CAMERA_HOME.position, c.p));
    const axis = front
      ? normalize(vec(), add(vec(), scale(vec(), c.n, 0.6), scale(vec(), toCam, 0.4)))
      : normalize(vec(), add(vec(), c.n, vec(0, 0.25, 0)));
    out.push({ kind, p: c.p, axis, r: rr });
  }
  return out;
}

export interface BouquetResult {
  cloud: CloudData;
  parts: Record<string, number>;
  ms: number;
}

export function buildBouquet(spacing: number, seed = 27): BouquetResult {
  const t0 = performance.now();
  const rng = new Rng(seed);
  // ước lượng số hạt: đo được ~793 nghìn ở khoảng cách 0,0085; mật độ ∝ 1/khoảng cách²
  const estimate = Math.ceil(793_000 * (0.0085 / spacing) ** 2 * 1.06);
  const b = new CloudBuilder(rng, estimate);
  const parts: Record<string, number> = {};
  const section = (name: string, fn: () => void) => {
    const c0 = b.count;
    fn();
    parts[name] = (parts[name] ?? 0) + b.count - c0;
  };
  const byHeight = (a: number, c: number, y0: number, y1: number) => (p: V3) => mix(a, c, smoothstep(y0, y1, p.y));

  // 1) Ống giấy dưới cùng → voan → nơ (dựng từ dưới lên)
  section('giấy (ống dưới)', () => {
    b.timing = byHeight(0, 0.1, -1.25, 0);
    buildSleeve(b, spacing, rng);
  });
  section('voan', () => {
    b.timing = byHeight(0.08, 0.2, -0.8, 0.4);
    buildTulleSkirt(b, spacing, rng);
    for (const spec of TULLE_LOOPS) buildTulleLoop(b, spec, spacing, rng);
  });
  section('nơ', () => {
    b.timing = byHeight(0.18, 0.27, -0.5, 0.1);
    const sp = spacing * 0.8;
    const knot = photoOnPlaneZ(225, 318, 0.26);
    buildRibbonBand(b, knot, sp, rng);
    // các vòng nơ rủ xuống quanh nút (đo hướng & độ dài trên ảnh): [hướng°, dài, phồng, nhô trước]
    const loops: Array<[number, number, number, number]> = [
      [228, 0.24, 0.08, 0.3],
      [262, 0.26, 0.08, 0.35],
      [292, 0.25, 0.08, 0.3],
      [318, 0.22, 0.07, 0.2],
      [40, 0.15, 0.06, 0.1],
      [150, 0.15, 0.06, 0.05],
    ];
    for (const [angle, length, depth, forward] of loops) buildBowLoop(b, knot, { angle, length, depth, forward }, sp, rng);
    const tails: Array<[number, number, number, [number, number, number], number]> = [
      [165, 358, 0.3, [-0.03, 0.02, 0.03], 25],
      [204, 368, 0.33, [-0.01, 0.0, 0.04], -15],
      [240, 366, 0.33, [0.02, 0.0, 0.04], 20],
      [286, 372, 0.3, [0.03, 0.02, 0.02], -30],
    ];
    for (const [px, py, z, bulge, twist] of tails) buildTail(b, knot, { end: photoOnPlaneZ(px, py, z), bulge, twist }, sp, rng);
  });

  // 2) Giấy gói vương miện
  section('giấy (vương miện)', () => {
    b.timing = byHeight(0.22, 0.52, 0, 1.9);
    for (const [px, py, rho, side, width, tilt, bulge, face] of PHOTO_SHEETS) {
      const tip = photoOnCylinder(px, py, rho, side === 'far');
      const spec: SheetSpec = { phi: Math.atan2(tip.z, tip.x) / DEG, tip: [rho, tip.y], width, tilt, bulge, face };
      buildSheet(b, spec, spacing, rng);
    }
  });

  // 3) Nền lá xanh lấp khe giữa các bông (nằm sâu bên trong, trong bóng râm)
  section('lá nền', () => {
    b.timing = byHeight(0.42, 0.56, 0.4, 1.7);
    const col: [number, number, number] = [0, 0, 0];
    const k = 0.8;
    const fn = (th: number, ph: number, out: V3) => {
      const wob = k * (1 + 0.05 * Math.sin(5 * th + 3 * ph) * Math.sin(4 * ph - 2 * th));
      return set(
        out,
        DOME_C.x + DOME_R.x * wob * Math.sin(th) * Math.cos(ph),
        DOME_C.y + DOME_R.y * wob * Math.cos(th),
        DOME_C.z + DOME_R.z * wob * Math.sin(th) * Math.sin(ph),
      );
    };
    sampleSurface(
      fn,
      {
        u: [0, 112 * DEG],
        v: [0, TAU],
        spacing: spacing * 1.4,
        rng,
        jitter: 0.45,
        // phía sau bị giấy che phần dưới → không cần lá ở đó
        keep: (th, ph) => th < mix(112, 75, Math.max(0, -Math.sin(ph))) * DEG,
      },
      (s) => {
        const t = 0.5 + 0.5 * Math.sin(s.u * 23 + s.v * 7) * Math.sin(s.v * 19 - s.u * 5);
        const c = t > 0.5 ? PAL.LEAF_OLIVE.body : PAL.LEAF_OLIVE.base;
        col[0] = c[0] * 0.55;
        col[1] = c[1] * 0.55;
        col[2] = c[2] * 0.55;
        b.push(s.p, s.n, col, spacing * 1.35, MAT.leaf);
      },
    );
  });

  // 4) Các bông hoa: theo ảnh → lấp phía sau → rải thêm hoa ngẫu nhiên vào mọi khe hở
  const heads: Head[] = [];
  const toCam = vec();
  for (const [kind, px, py, rpx] of PHOTO_FLOWERS) {
    const hit = photoOnDome(px, py, 1);
    normalize(toCam, sub(toCam, CAMERA_HOME.position, hit.p));
    const axis = normalize(vec(), add(vec(), scale(vec(), hit.n, 0.6), scale(vec(), toCam, 0.4)));
    heads.push({ kind, p: hit.p, axis, r: pxToWorld(rpx, hit.p) * FLOWER_SCALE });
  }
  heads.push(...fillHidden(rng, heads));
  heads.push(...fillGaps(rng, heads));
  section('hoa', () => {
    for (const h of heads) {
      const T0 = 0.52 + 0.34 * smoothstep(0.3, 1.75, h.p.y) + rng.next() * 0.03;
      b.timing = (p) => T0 + 0.07 * Math.min(1.3, dist(p, h.p) / h.r);
      buildHead(b, h, spacing * 0.9, rng);
    }
  });
  parts['số bông'] = heads.length;

  // 5) Lá, nụ, bông dài, bạch đàn
  section('lá & nụ & cành', () => {
    b.timing = byHeight(0.84, 0.97, 0.4, 2.0);
    for (const [px, py, lpx, ang] of PHOTO_LEAVES) {
      const hit = photoOnDome(px, py, 0.95);
      const dir = normalize(vec(), add(vec(), scale(vec(), screenDir(ang), 0.8), scale(vec(), hit.n, 0.4)));
      const len = pxToWorld(lpx, hit.p) * 1.6;
      buildLeaf(b, { frame: Frame.fromYZ(hit.p, dir, hit.n, len), palette: PAL.LEAF_OLIVE, spacing, rng, width: 0.38 });
    }
    for (const [px, py, lpx, ang] of PHOTO_BUDS) {
      const hit = photoOnDome(px, py, 0.97);
      const dir = normalize(vec(), add(vec(), scale(vec(), screenDir(ang), 0.75), scale(vec(), hit.n, 0.6)));
      const len = pxToWorld(lpx, hit.p);
      buildBud(b, { frame: Frame.fromAxis(addScaled(vec(), hit.p, dir, -len * 0.35), dir, rng.next() * TAU, len), palette: PAL.BUD_LIME, spacing, rng, stem: 0.6 });
    }
    buildFloretCluster(b, photoOnDome(318, 172, 1.02).p, 0.035, PAL.BUD_LIME.tip, spacing, rng);
    for (const [pal, bx, by, tx, ty] of PHOTO_SPIKES) {
      const base = photoOnDome(bx, by, 0.85);
      const tip = photoAtDepth(tx, ty, depthOf(base.p) - 0.12);
      const ctrl = addScaled(vec(), scale(vec(), add(vec(), base.p, tip), 0.5), base.n, 0.08);
      buildSpike(b, { base: base.p, ctrl, tip, palette: pal, spacing, rng, floret: 0.012 });
    }
    for (const [bx, by, tx, ty] of PHOTO_EUCALYPTUS) {
      const base = photoOnDome(bx, by, 0.88);
      const tip = photoAtDepth(tx, ty, depthOf(base.p) - 0.1);
      const ctrl = addScaled(vec(), scale(vec(), add(vec(), base.p, tip), 0.5), base.n, 0.07);
      buildEucalyptus(b, { base: base.p, ctrl, tip, palette: PAL.LEAF_EUCALYPTUS, spacing, rng, leaf: 0.07 });
    }
    // vài cành phía sau cho đầy đặn khi xoay (không lộ ở góc nhìn của ảnh)
    for (const az of [-140, -95, -40]) {
      const a = az * DEG;
      const base = vec(DOME_C.x + Math.cos(a) * 0.5, DOME_C.y + 0.3, Math.sin(a) * 0.5);
      const tip = vec(DOME_C.x + Math.cos(a) * 0.95, DOME_C.y + 0.62, Math.sin(a) * 0.9);
      const ctrl = vec((base.x + tip.x) / 2, (base.y + tip.y) / 2 + 0.08, (base.z + tip.z) / 2);
      if (az === -95) buildSpike(b, { base, ctrl, tip, palette: PAL.SPIKE_VIOLET, spacing, rng, floret: 0.012 });
      else buildEucalyptus(b, { base, ctrl, tip, palette: PAL.LEAF_EUCALYPTUS, spacing, rng, leaf: 0.07 });
    }
  });

  return { cloud: b.finish(), parts, ms: performance.now() - t0 };
}
