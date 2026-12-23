/**
 * NƠ LỤA HỒNG ở cổ bó hoa: một vòng quấn quanh cổ, nút thắt, các vòng nơ và các dải đuôi.
 *
 * • Vòng nơ = "ống dẹt": tâm dải đi theo một elip từ nút ra xa rồi quay về,
 *     dọc   = L·(1 − cos θ)/2,  sâu = D·sin θ/2  (lớp trước / lớp sau),
 *   bề rộng dải hẹp ở nút (bị thắt), rộng nhất ở đầu vòng.
 * • Dải đuôi = đường Bézier buông xuống, dải xoắn nhẹ dọc chiều dài, cuối dải cắt khía chữ V.
 * • Ruy băng trong ảnh có viền hồng đậm và chữ in trắng ở giữa → tô màu theo vị trí ngang dải.
 */
import { MAT, type CloudBuilder } from '../cloud';
import {
  Frame,
  type V3,
  vec,
  set,
  cross,
  normalize,
  bezier2,
  bezier2Tangent,
  smoothstep,
  fmod,
  TAU,
  DEG,
} from '../math';
import { type RGB, mixRGB, copyRGB } from '../color';
import { sampleSurface } from '../sampler';
import type { Rng } from '../random';
import { RIBBON } from '../palette';

/** nửa bề rộng dải ruy băng (ảnh: dải rộng ~7 px ≈ 0.045 đơn vị) */
const HALF_W = 0.036;

function ribbonColor(w: number, along: number, out: RGB): RGB {
  const aw = Math.abs(w);
  copyRGB(RIBBON.body, out);
  if (aw > 0.72) mixRGB(out, RIBBON.edge, smoothstep(0.72, 0.9, aw), out);
  // chữ in trắng chạy dọc giữa dải
  else if (aw < 0.32 && fmod(along * 38, 1) < 0.42 && fmod(along * 7, 1) < 0.8) mixRGB(out, RIBBON.print, 0.8, out);
  return out;
}

/** Vòng quấn quanh cổ + nút thắt tại `knot` (phía trước cổ bó hoa). */
export function buildRibbonBand(b: CloudBuilder, knot: V3, spacing: number, rng: Rng): void {
  const col: RGB = [0, 0, 0];
  const fn = (yy: number, ph: number, out: V3) => {
    const R = 0.215 + 0.004 * Math.sin(ph * 14);
    return set(out, R * Math.cos(ph), knot.y + yy, R * Math.sin(ph));
  };
  sampleSurface(fn, { u: [-HALF_W, HALF_W], v: [0, TAU], spacing, rng }, (s) => {
    ribbonColor(s.u / HALF_W, s.v * 0.215, col);
    b.push(s.p, s.n, col, spacing, MAT.satin);
  });
  // nút thắt: một khối elip nhỏ
  const F = Frame.fromYZ(knot, vec(0, 1, 0), vec(0, 0, 1));
  const knotFn = (th: number, ph: number, out: V3) =>
    F.point(out, 0.045 * Math.sin(th) * Math.cos(ph), 0.04 * Math.cos(th), 0.032 * Math.sin(th) * Math.sin(ph) + 0.01);
  sampleSurface(knotFn, { u: [0, Math.PI], v: [0, TAU], spacing, rng }, (s) => {
    ribbonColor(Math.cos(s.u), s.v * 0.04, col);
    set(s.n, -s.n.x, -s.n.y, -s.n.z);
    b.push(s.p, s.n, col, spacing, MAT.satin);
  });
}

export interface BowLoopSpec {
  /** hướng vòng trong mặt phẳng nhìn từ trước (độ): 0 = sang phải, 90 = lên trên */
  angle: number;
  length: number;
  depth: number;
  /** nghiêng hướng vòng về phía trước (+) hoặc ra sau (−) */
  forward?: number;
}

export function buildBowLoop(b: CloudBuilder, knot: V3, spec: BowLoopSpec, spacing: number, rng: Rng): void {
  const a = spec.angle * DEG;
  const dir = vec(Math.cos(a), Math.sin(a), spec.forward ?? 0.25);
  const F = Frame.fromYZ(knot, dir, vec(0, 0, 1));
  const col: RGB = [0, 0, 0];
  const fn = (w: number, tau: number, out: V3) => {
    const th = tau * TAU;
    const along = (spec.length * (1 - Math.cos(th))) / 2;
    const dep = (spec.depth * Math.sin(th)) / 2;
    const wid = HALF_W * 1.1 * (0.4 + 0.6 * Math.sin(th / 2));
    return F.point(out, w * wid, along, dep + 0.012 * Math.sin(th * 2 + w));
  };
  sampleSurface(fn, { u: [-1, 1], v: [0, 1], spacing, rng }, (s) => {
    ribbonColor(s.u, s.v * spec.length * 2, col);
    b.push(s.p, s.n, col, spacing, MAT.satin);
  });
}

export interface TailSpec {
  /** điểm cuối dải (toạ độ thế giới) */
  end: V3;
  /** độ cong: điểm điều khiển lệch khỏi đường thẳng */
  bulge: [number, number, number];
  /** góc xoắn tổng dọc dải (độ) */
  twist: number;
}

export function buildTail(b: CloudBuilder, knot: V3, spec: TailSpec, spacing: number, rng: Rng): void {
  const p0 = knot;
  const p2 = spec.end;
  const p1 = vec((p0.x + p2.x) / 2 + spec.bulge[0], (p0.y + p2.y) / 2 + spec.bulge[1], (p0.z + p2.z) / 2 + spec.bulge[2]);
  const C = vec();
  const T = vec();
  const W0 = vec();
  const W1 = vec();
  const view = vec(0, 0, 1);
  const tw = spec.twist * DEG;
  const fn = (w: number, s: number, out: V3) => {
    bezier2(C, p0, p1, p2, s);
    bezier2Tangent(T, p0, p1, p2, s);
    normalize(T, T);
    cross(W0, T, view); // hướng bề ngang khi dải nằm phẳng quay mặt ra trước
    normalize(W0, W0);
    cross(W1, W0, T); // hướng pháp tuyến dải
    const ang = tw * s + 0.35 * Math.sin(s * 5);
    const c = Math.cos(ang);
    const sn = Math.sin(ang);
    const hw = HALF_W * w;
    return set(out, C.x + (W0.x * c + W1.x * sn) * hw, C.y + (W0.y * c + W1.y * sn) * hw, C.z + (W0.z * c + W1.z * sn) * hw);
  };
  const col: RGB = [0, 0, 0];
  sampleSurface(
    fn,
    { u: [-1, 1], v: [0.02, 1], spacing, keep: (w, s) => s <= 1 - 0.09 * (1 - Math.abs(w)), rng },
    (s) => {
      ribbonColor(s.u, s.v * 0.5, col);
      b.push(s.p, s.n, col, spacing, MAT.satin);
    },
  );
}
