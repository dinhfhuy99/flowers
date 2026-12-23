/**
 * CẨM CHƯỚNG — cùng ý tưởng xoắn ốc như hoa hồng, nhưng:
 *   • nhiều cánh hơn (~8 cánh/vòng, 5 vòng ≈ 40 cánh), khe giữa các cánh nông
 *   • mép cánh có RĂNG CƯA (sin tần số cao theo t) — đặc trưng "pinked edge"
 *   • cánh GỢN SÓNG (frill): độ khum y được cộng thêm sóng sin theo t và x
 *   • cánh trong ngắn và dựng đứng, cánh ngoài rủ xuống → khối tròn bồng bềnh
 */
import { MAT, type CloudBuilder } from '../cloud';
import { Frame, type V3, vec, set, fmod, smoothstep, mix, TAU } from '../math';
import { type RGB, mixRGB, scaleRGB } from '../color';
import { sampleSurface } from '../sampler';
import type { Rng } from '../random';
import type { FlowerPalette } from '../palette';

export interface CarnationOptions {
  frame: Frame; // s = bán kính bông
  palette: FlowerPalette;
  spacing: number;
  rng: Rng;
  turns?: number;
  petals?: number;
  phase?: number;
}

export function buildCarnation(b: CloudBuilder, o: CarnationOptions): void {
  const turns = o.turns ?? 5;
  const k = o.petals ?? 8.3;
  const phase = o.phase ?? o.rng.next() * TAU;
  const tEnd = turns * TAU;
  const ruffle = 17;
  const serr = 41;
  const pal = o.palette;
  const L = vec();
  const col: RGB = [0, 0, 0];

  const local = (x: number, t: number, out: V3) => {
    const kk = t / tEnd; // 0 ngoài → 1 trong
    const p = mix(1.95, 0.3, Math.pow(kk, 0.7));
    const m = 1 - fmod(k * t, TAU) / Math.PI;
    let u = (1 - 0.28 * m * m * m * m) * mix(1, 0.5, kk);
    u *= 1 - 0.09 * x * x * x * (0.5 + 0.5 * Math.sin(t * serr + phase)); // răng cưa
    const frill = 0.09 * x * x * Math.sin(t * ruffle + x * 7 + phase) + 0.035 * x * Math.sin(t * ruffle * 2.3 + 1.7);
    const q = x * x - x;
    const y = 1.4 * q * q * Math.sin(p) + frill;
    const sp = Math.sin(p);
    const cp = Math.cos(p);
    const r = u * (x * sp + y * cp);
    const h = u * (x * cp - y * sp);
    return set(out, r * Math.cos(t), h * 0.72, r * Math.sin(t));
  };

  const fn = (x: number, t: number, out: V3) => {
    local(x, t, L);
    return o.frame.point(out, L.x, L.y, L.z);
  };

  sampleSurface(fn, { u: [0.08, 1], v: [0, tEnd], spacing: o.spacing, thin: true, rng: o.rng }, (s) => {
    const depth = s.v / tEnd;
    const x = s.u;
    mixRGB(pal.base, pal.body, smoothstep(0.05, 0.45, x), col);
    mixRGB(col, pal.edge, smoothstep(0.72, 1.0, x) * 0.85, col);
    mixRGB(col, pal.heart, smoothstep(0.6, 1.0, depth) * 0.25, col);
    // gợn sóng của mép cánh: chỗ lồi sáng, chỗ lõm tối → cảm giác diềm xếp nếp
    const frillShade = 0.92 + 0.12 * Math.sin(s.v * ruffle + x * 7 + phase);
    const ao = mix(0.7, 1, smoothstep(0.1, 0.6, x)) * mix(1, 0.86, smoothstep(0.45, 1, depth)) * frillShade;
    scaleRGB(col, ao, col);
    b.push(s.p, s.n, col, o.spacing, MAT.petal);
  });
}
