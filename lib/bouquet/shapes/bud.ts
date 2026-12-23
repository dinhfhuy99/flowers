/**
 * NỤ CÁT TƯỜNG xanh chanh: thân nụ hình giọt nước, 5 cánh cuộn xoắn quanh nụ
 * (rãnh xoắn = cos(5φ + 10s)), kèm một đoạn cuống ngắn.
 */
import { MAT, type CloudBuilder } from '../cloud';
import { Frame, type V3, vec, set, smoothstep, TAU } from '../math';
import { type RGB, mixRGB, scaleRGB } from '../color';
import { sampleSurface, sampleCurve } from '../sampler';
import type { Rng } from '../random';
import type { BudPalette } from '../palette';

export interface BudOptions {
  frame: Frame; // gốc = chân nụ, trục y = hướng nụ; s = chiều dài nụ
  palette: BudPalette;
  spacing: number;
  rng: Rng;
  /** độ dài cuống (theo đơn vị chiều dài nụ) */
  stem?: number;
}

export function buildBud(b: CloudBuilder, o: BudOptions): void {
  const pal = o.palette;
  const col: RGB = [0, 0, 0];
  const fn = (s: number, ph: number, out: V3) => {
    const prof = Math.pow(Math.sin(Math.PI * Math.pow(s, 0.8)), 0.85);
    const R = 0.3 * prof * (1 - 0.12 * (0.5 + 0.5 * Math.cos(5 * ph + 10 * s)));
    return o.frame.point(out, R * Math.cos(ph), s, R * Math.sin(ph));
  };
  sampleSurface(fn, { u: [0.03, 0.985], v: [0, TAU], spacing: o.spacing, rng: o.rng }, (q) => {
    const groove = 0.5 + 0.5 * Math.cos(5 * q.v + 10 * q.u);
    mixRGB(pal.base, pal.body, smoothstep(0, 0.45, q.u), col);
    mixRGB(col, pal.tip, smoothstep(0.55, 1, q.u) * 0.75, col);
    scaleRGB(col, 1 - 0.2 * groove, col);
    b.push(q.p, q.n, col, o.spacing, MAT.leaf);
  });

  const stemLen = o.stem ?? 0.9;
  const T = vec();
  const curve = (v: number, out: V3) => o.frame.point(out, 0.05 * Math.sin(v * 2), -v * stemLen, 0);
  sampleCurve(curve, 0, 1, o.spacing * 0.9, o.rng, (c) => {
    o.frame.dir(T, 1, 0, 0);
    b.push(c.p, T, pal.stem, o.spacing * 0.85, MAT.stem);
  });
}

/** Một cụm hoa nhỏ li ti vàng xanh (cạnh bông tím xanh bên phải ảnh). */
export function buildFloretCluster(b: CloudBuilder, center: V3, radius: number, color: RGB, spacing: number, rng: Rng): void {
  const n = Math.max(12, Math.round((4 * Math.PI * radius * radius) / (spacing * spacing)));
  const P = vec();
  const Nn = vec();
  const col: RGB = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const z = 1 - (2 * (i + 0.5)) / n;
    const r = Math.sqrt(1 - z * z);
    const a = i * 2.39996;
    const bumpy = 1 + 0.25 * Math.sin(a * 5) * Math.sin(z * 9);
    set(Nn, r * Math.cos(a), z, r * Math.sin(a));
    set(P, center.x + Nn.x * radius * bumpy, center.y + Nn.y * radius * bumpy, center.z + Nn.z * radius * bumpy);
    scaleRGB(color, 0.8 + 0.35 * rng.next(), col);
    b.push(P, Nn, col, spacing, MAT.petal);
  }
}
