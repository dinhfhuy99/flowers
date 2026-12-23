/**
 * LÁ (dùng chung cho lá bạch đàn, lá lấp khe).
 *
 * Toạ độ cục bộ: lá mọc theo +y, bề ngang theo x, mặt trên hướng +z.
 *   s ∈ [0,1] dọc gân giữa, w ∈ [−1,1] ngang lá
 *   Gân giữa cong xuống với độ cong không đổi `arch`:
 *       tiếp tuyến (0, cos(a·s), −sin(a·s))  →  tích phân ra dạng đóng
 *       cy = sin(a·s)/a,  cz = (cos(a·s) − 1)/a
 *   Bề rộng W(s) = width · √s · (1−s)^0.9 / 0.4017   (chuẩn hoá để max = width)
 *   Gập chữ V dọc gân + gợn sóng mép lá.
 */
import { MAT, type CloudBuilder, type Mat } from '../cloud';
import { Frame, type V3, smoothstep, mix, fmod } from '../math';
import { type RGB, mixRGB, scaleRGB } from '../color';
import { sampleSurface } from '../sampler';
import type { Rng } from '../random';
import type { LeafPalette } from '../palette';

export interface LeafOptions {
  frame: Frame; // gốc = cuống lá, s = chiều dài lá
  palette: LeafPalette;
  spacing: number;
  rng: Rng;
  width?: number;
  arch?: number;
  fold?: number;
  wave?: number;
  mat?: Mat;
}

const leafShape = (s: number) => (Math.sqrt(s) * Math.pow(1 - s, 0.9)) / 0.4017;

export function buildLeaf(b: CloudBuilder, o: LeafOptions): void {
  const width = o.width ?? 0.36;
  const a = o.arch ?? 0.5;
  const fold = o.fold ?? 0.22;
  const wave = o.wave ?? 0.02;
  const pal = o.palette;
  const col: RGB = [0, 0, 0];

  const fn = (s: number, w: number, out: V3) => {
    const W = width * leafShape(s);
    const cy = a > 1e-4 ? Math.sin(a * s) / a : s;
    const cz = a > 1e-4 ? (Math.cos(a * s) - 1) / a : 0;
    const ny = Math.sin(a * s);
    const nz = Math.cos(a * s);
    const off = fold * Math.pow(Math.abs(w), 1.4) * W + wave * Math.sin(s * 14 + w * 2) * w * w;
    return o.frame.point(out, w * W, cy + ny * off, cz + nz * off);
  };

  sampleSurface(fn, { u: [0.01, 0.995], v: [-1, 1], spacing: o.spacing, rng: o.rng }, (q) => {
    const aw = Math.abs(q.v);
    mixRGB(pal.base, pal.body, smoothstep(0.0, 0.35, q.u), col);
    mixRGB(col, pal.edge, smoothstep(0.65, 1, aw) * 0.6, col);
    // gân giữa + gân phụ chạy chéo về phía ngọn
    if (aw < 0.07) mixRGB(col, pal.rib, 0.75, col);
    else if (fmod((q.u - 0.4 * aw) * 9, 1) < 0.11) mixRGB(col, pal.rib, 0.25, col);
    scaleRGB(col, mix(0.7, 1, smoothstep(0, 0.3, q.u)), col);
    b.push(q.p, q.n, col, o.spacing, o.mat ?? MAT.leaf);
  });
}
