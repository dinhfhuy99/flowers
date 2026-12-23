/**
 * CON BƯỚM phát sáng (giống video): dựng trong toạ độ cục bộ — thân dọc +z, cánh xoè theo ±x.
 * Mỗi hạt mang thêm `side` (−1 cánh trái, +1 cánh phải, 0 thân) và `hind` (cánh sau) để
 * vertex shader xoay cánh quanh thân → vỗ cánh mà không phải cập nhật lại dữ liệu.
 */
import { type V3, vec, set, smoothstep, TAU } from '../math';
import { hex, type RGB, mixRGB } from '../color';
import { sampleSurface, sampleCurve } from '../sampler';
import { Rng } from '../random';

export interface ButterflyData {
  count: number;
  position: Float32Array;
  color: Float32Array;
  size: Float32Array;
  side: Float32Array;
  hind: Float32Array;
}

// bướm hồng nhạt: gốc cánh hồng đậm hơn một chút, mép cánh gần như trắng hồng
const C_INNER = hex('#f27aa8');
const C_MID = hex('#f9a8c9');
const C_OUTER = hex('#ffd2e4');
const C_RIM = hex('#fff1f7');
const C_BODY = hex('#e88ab0');

/** Kích thước con bướm trong thế giới (độ dài một cánh trước). */
export const BUTTERFLY_SCALE = 0.14;

export function buildButterfly(seed = 7): ButterflyData {
  const rng = new Rng(seed);
  const pos: number[] = [];
  const col: number[] = [];
  const size: number[] = [];
  const side: number[] = [];
  const hind: number[] = [];
  const sp = 0.03; // khoảng cách hạt (đơn vị cục bộ)
  const worldSize = sp * BUTTERFLY_SCALE * 1.35;
  const push = (p: V3, c: RGB, s: number, sd: number, h: number) => {
    pos.push(p.x, p.y, p.z);
    col.push(c[0], c[1], c[2]);
    size.push(s);
    side.push(sd);
    hind.push(h);
  };

  const wing = (sd: number, isHind: boolean) => {
    const a0 = isHind ? -1.75 : -0.2;
    const a1 = isHind ? 0.05 : 1.4;
    const root = isHind ? vec(0.03, 0, 0.02) : vec(0.03, 0, 0.12);
    const radius = (a: number) => {
      const t = (a - a0) / (a1 - a0);
      const lobe = Math.pow(Math.max(0, Math.sin(Math.PI * t)), isHind ? 0.55 : 0.5);
      if (isHind) return 0.8 * lobe * (0.85 + 0.25 * Math.exp(-(((a + 0.9) / 0.4) ** 2))) + 0.22 * Math.exp(-(((a + 1.5) / 0.08) ** 2));
      return lobe * (0.72 + 0.38 * Math.exp(-(((a - 0.6) / 0.38) ** 2)));
    };
    const fn = (rho: number, a: number, out: V3) => {
      const r = rho * radius(a);
      return set(out, sd * (root.x + r * Math.cos(a)), 0.04 * rho * rho, root.z + r * Math.sin(a));
    };
    const c: RGB = [0, 0, 0];
    sampleSurface(fn, { u: [0.04, 1], v: [a0, a1], spacing: sp, rng, jitter: 0.35 }, (s) => {
      mixRGB(C_INNER, C_MID, smoothstep(0.05, 0.45, s.u), c);
      mixRGB(c, C_OUTER, smoothstep(0.6, 0.9, s.u), c);
      if (s.u > 0.93) mixRGB(c, C_RIM, 0.8, c);
      push(s.p, c, worldSize * (s.u > 0.93 ? 1.25 : 1), sd, isHind ? 1 : 0);
    });
  };
  for (const sd of [-1, 1]) {
    wing(sd, false);
    wing(sd, true);
  }

  // thân + đầu
  const body = (th: number, ph: number, out: V3) =>
    set(out, 0.045 * Math.sin(th) * Math.cos(ph), 0.045 * Math.sin(th) * Math.sin(ph), 0.08 + 0.4 * Math.cos(th));
  sampleSurface(body, { u: [0.05, Math.PI - 0.05], v: [0, TAU], spacing: sp * 0.8, rng }, (s) => push(s.p, C_BODY, worldSize, 0, 0));
  // râu
  for (const sd of [-1, 1]) {
    sampleCurve(
      (v, out) => set(out, sd * (0.02 + 0.2 * v), 0.02 + 0.14 * v * v, 0.48 + 0.42 * v),
      0,
      1,
      sp * 0.8,
      rng,
      (c) => push(c.p, C_OUTER, worldSize * (c.v > 0.92 ? 1.6 : 0.8), 0, 0),
    );
  }

  return {
    count: side.length,
    position: new Float32Array(pos),
    color: new Float32Array(col),
    size: new Float32Array(size),
    side: new Float32Array(side),
    hind: new Float32Array(hind),
  };
}
