/**
 * HOA HỒNG — mặt cong tham số dạng xoắn ốc (biến thể công thức "3D rose").
 *
 *   x ∈ [0,1] : từ gốc cánh (tâm bông) ra mép cánh
 *   t         : góc xoắn ốc; t nhỏ = cánh ngoài cùng, t lớn = cánh trong cùng
 *
 *   p(t) = (π/2)·e^(−t / 8π)            góc nghiêng của cánh so với trục bông:
 *                                       cánh ngoài ~90–105° (xoè ngang, hơi rủ),
 *                                       cánh trong ~14° (dựng đứng → búp ở giữa)
 *   u(t) = 1 − (1 − mod(k·t, 2π)/π)⁴ / 2  mỗi vòng xoắn có k cánh: giữa cánh dài (u=1),
 *                                       hai mép cánh ngắn lại (u=0.5) → khía giữa các cánh
 *   y(x) = 2(x² − x)²·sin p + c·x⁶       độ khum lòng thìa của cánh + mép cánh ngoài cuộn ngược
 *   r = u·(x·sin p + y·cos p),  h = u·(x·cos p − y·sin p)    (quay profile (x,y) một góc p)
 *   P = (r·cos t, h, r·sin t)
 */
import { MAT, type CloudBuilder } from '../cloud';
import { Frame, type V3, vec, set, fmod, smoothstep, mix, TAU } from '../math';
import { type RGB, mixRGB, scaleRGB } from '../color';
import { sampleSurface } from '../sampler';
import type { Rng } from '../random';
import type { FlowerPalette } from '../palette';

export interface RoseOptions {
  /** gốc = tâm bông; trục y = hướng bông nhìn ra; s = bán kính bông (world) */
  frame: Frame;
  palette: FlowerPalette;
  spacing: number;
  rng: Rng;
  /** số cánh trên một vòng xoắn (~3.6) */
  petals?: number;
  /** t của cánh ngoài cùng: âm hơn → bông nở hơn */
  open?: number;
  /** t của cánh trong cùng */
  end?: number;
  /** hệ số chiều cao của bông */
  height?: number;
  /** độ cuộn ngược mép cánh ngoài */
  curl?: number;
}

const HALF_PI = Math.PI / 2;

export function roseLocal(
  x: number,
  t: number,
  k: number,
  tStart: number,
  tEnd: number,
  height: number,
  curl: number,
  out: V3,
): V3 {
  const p = HALF_PI * Math.exp(-t / (8 * Math.PI));
  const m = 1 - fmod(k * t, TAU) / Math.PI;
  const u = 1 - (m * m * m * m) / 2;
  const outer = 1 - smoothstep(0, 0.5, (t - tStart) / (tEnd - tStart));
  const q = x * x - x;
  const x3 = x * x * x;
  const y = 2 * q * q * Math.sin(p) + curl * outer * x3 * x3;
  const sp = Math.sin(p);
  const cp = Math.cos(p);
  const r = u * (x * sp + y * cp);
  const h = u * (x * cp - y * sp);
  return set(out, r * Math.cos(t), h * height, r * Math.sin(t));
}

export function buildRose(b: CloudBuilder, o: RoseOptions): void {
  const k = o.petals ?? 3.6;
  const tStart = o.open ?? -1.1 * Math.PI;
  const tEnd = o.end ?? 15 * Math.PI;
  const height = o.height ?? 0.85;
  const curl = o.curl ?? 0.14;
  const pal = o.palette;
  const L = vec();
  const col: RGB = [0, 0, 0];

  const fn = (x: number, t: number, out: V3) => {
    roseLocal(x, t, k, tStart, tEnd, height, curl, L);
    return o.frame.point(out, L.x, L.y, L.z);
  };

  sampleSurface(fn, { u: [0.1, 1], v: [tStart, tEnd], spacing: o.spacing, thin: true, rng: o.rng }, (s) => {
    const depth = (s.v - tStart) / (tEnd - tStart); // 0 = cánh ngoài, 1 = cánh trong
    const x = s.u;
    mixRGB(pal.base, pal.body, smoothstep(0.05, 0.5, x), col);
    mixRGB(col, pal.edge, smoothstep(0.8, 1.0, x) * 0.75, col);
    mixRGB(col, pal.heart, smoothstep(0.55, 1.0, depth) * 0.35, col);
    // khe giữa hai cánh kề nhau (u ≈ 0.5) tối hơn → đọc được từng cánh
    const m = Math.abs(1 - fmod(k * s.v, TAU) / Math.PI);
    // "ambient occlusion" nướng sẵn: gốc cánh, khe cánh và các vòng cánh trong bị che sáng
    const ao =
      mix(0.7, 1, smoothstep(0.1, 0.55, x)) * mix(1, 0.84, smoothstep(0.45, 1, depth)) * (1 - 0.22 * smoothstep(0.8, 1, m));
    scaleRGB(col, ao, col);
    b.push(s.p, s.n, col, o.spacing, MAT.petal);
  });
}
