/**
 * CÀNH PHỤ: bạch đàn (lá nhỏ mọc đối) và bông dài tím (oải hương / limonium).
 * Cả hai đều dựng trên một cuống là đường cong Bézier bậc 2: gốc → điểm điều khiển → ngọn.
 */
import { MAT, type CloudBuilder } from '../cloud';
import {
  Frame,
  type V3,
  vec,
  set,
  copy,
  cross,
  normalize,
  anyPerpendicular,
  bezier2,
  bezier2Tangent,
  smoothstep,
  addScaled,
  mix,
  TAU,
} from '../math';
import { type RGB, mixRGB } from '../color';
import { sampleCurve } from '../sampler';
import type { Rng } from '../random';
import type { LeafPalette, SpikePalette } from '../palette';
import { STEM } from '../palette';
import { buildLeaf } from './leaf';

export interface SprigOptions {
  base: V3;
  ctrl: V3;
  tip: V3;
  spacing: number;
  rng: Rng;
}

function curveLength(p0: V3, p1: V3, p2: V3): number {
  const A = vec();
  const B = vec();
  bezier2(A, p0, p1, p2, 0);
  let L = 0;
  for (let i = 1; i <= 32; i++) {
    bezier2(B, p0, p1, p2, i / 32);
    L += Math.hypot(B.x - A.x, B.y - A.y, B.z - A.z);
    copy(A, B);
  }
  return L;
}

function buildStem(b: CloudBuilder, o: SprigOptions, color: RGB, until = 1): void {
  const N = vec();
  sampleCurve(
    (v, out) => bezier2(out, o.base, o.ctrl, o.tip, v),
    0,
    until,
    o.spacing * 0.8,
    o.rng,
    (c) => {
      anyPerpendicular(N, c.t);
      b.push(c.p, N, color, o.spacing * 0.9, MAT.stem);
    },
  );
}

/** Bạch đàn lá nhỏ: các cặp lá mọc đối, cặp sau xoay 90° so với cặp trước. */
export function buildEucalyptus(b: CloudBuilder, o: SprigOptions & { palette: LeafPalette; leaf?: number }): void {
  buildStem(b, o, STEM.brown);
  const L = curveLength(o.base, o.ctrl, o.tip);
  const leafLen = o.leaf ?? 0.075;
  const step = leafLen * 0.55;
  const nodes = Math.max(3, Math.floor((L * 0.88) / step));
  const C = vec();
  const T = vec();
  const S = vec();
  const S2 = vec();
  const D = vec();
  const Z = vec();
  for (let i = 0; i < nodes; i++) {
    const s = 0.12 + (0.86 * i) / (nodes - 1);
    bezier2(C, o.base, o.ctrl, o.tip, s);
    bezier2Tangent(T, o.base, o.ctrl, o.tip, s);
    normalize(T, T);
    anyPerpendicular(S, T);
    // cặp lá xoay 90° sau mỗi đốt
    const rot = (i % 2) * (Math.PI / 2) + o.rng.range(-0.25, 0.25);
    cross(S2, T, S);
    set(S, S.x * Math.cos(rot) + S2.x * Math.sin(rot), S.y * Math.cos(rot) + S2.y * Math.sin(rot), S.z * Math.cos(rot) + S2.z * Math.sin(rot));
    for (const side of [1, -1]) {
      const ang = 0.95; // ~55° so với cuống
      set(D, T.x * Math.cos(ang) + S.x * side * Math.sin(ang), T.y * Math.cos(ang) + S.y * side * Math.sin(ang), T.z * Math.cos(ang) + S.z * side * Math.sin(ang));
      cross(Z, D, T);
      if (Z.y < 0) set(Z, -Z.x, -Z.y, -Z.z); // mặt trên của lá hướng lên trời
      const len = leafLen * mix(1, 0.55, s) * o.rng.range(0.85, 1.15);
      buildLeaf(b, {
        frame: Frame.fromYZ(vec(C.x, C.y, C.z), D, Z, len),
        palette: o.palette,
        spacing: o.spacing,
        rng: o.rng,
        width: 0.42,
        arch: 0.7,
        fold: 0.12,
        wave: 0.01,
      });
    }
  }
}

/** Bông dài (oải hương / limonium): các vòng nụ nhỏ xếp dày quanh nửa trên của cuống. */
export function buildSpike(
  b: CloudBuilder,
  o: SprigOptions & { palette: SpikePalette; from?: number; floret?: number },
): void {
  const from = o.from ?? 0.38;
  buildStem(b, o, o.palette.stem, from + 0.05);
  const L = curveLength(o.base, o.ctrl, o.tip);
  const fr0 = o.floret ?? 0.011;
  const whorlStep = fr0 * 1.7;
  const whorls = Math.max(4, Math.floor(((1 - from) * L) / whorlStep));
  const C = vec();
  const T = vec();
  const E1 = vec();
  const E2 = vec();
  const F = vec();
  const P = vec();
  const Nn = vec();
  const col: RGB = [0, 0, 0];
  const pal = o.palette;
  for (let w = 0; w < whorls; w++) {
    const s = from + ((w + 0.5) / whorls) * (1 - from);
    bezier2(C, o.base, o.ctrl, o.tip, s);
    bezier2Tangent(T, o.base, o.ctrl, o.tip, s);
    normalize(T, T);
    anyPerpendicular(E1, T);
    cross(E2, T, E1);
    const taper = 1 - 0.6 * smoothstep(0.7, 1, s);
    const count = 6;
    for (let j = 0; j < count; j++) {
      const a = (j / count) * TAU + w * 0.52 + o.rng.range(-0.2, 0.2);
      const rr = fr0 * 1.55 * taper;
      set(F, C.x + (E1.x * Math.cos(a) + E2.x * Math.sin(a)) * rr, C.y + (E1.y * Math.cos(a) + E2.y * Math.sin(a)) * rr, C.z + (E1.z * Math.cos(a) + E2.z * Math.sin(a)) * rr);
      addScaled(F, F, T, o.rng.range(-0.3, 0.3) * fr0);
      const fr = fr0 * taper * o.rng.range(0.8, 1.2);
      const m = Math.max(4, Math.round(((4 * Math.PI * fr * fr) / (o.spacing * o.spacing)) * 0.9));
      const shade = o.rng.next();
      for (let k = 0; k < m; k++) {
        const z = 1 - (2 * (k + 0.5)) / m;
        const r = Math.sqrt(1 - z * z);
        const ph = k * 2.39996 + shade * 6;
        // hệ trục của nụ nhỏ: dùng E1, E2, T
        set(
          Nn,
          E1.x * r * Math.cos(ph) + E2.x * r * Math.sin(ph) + T.x * z,
          E1.y * r * Math.cos(ph) + E2.y * r * Math.sin(ph) + T.y * z,
          E1.z * r * Math.cos(ph) + E2.z * r * Math.sin(ph) + T.z * z,
        );
        set(P, F.x + Nn.x * fr, F.y + Nn.y * fr, F.z + Nn.z * fr);
        mixRGB(pal.dark, pal.light, 0.25 + 0.5 * shade + 0.25 * Math.max(0, z), col);
        b.push(P, Nn, col, o.spacing, MAT.petal);
      }
    }
  }
}
