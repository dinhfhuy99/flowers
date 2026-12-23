/**
 * BỘ RẢI ĐIỂM LÊN BỀ MẶT THAM SỐ — trái tim của kỹ thuật point cloud.
 *
 * Mỗi bộ phận (cánh hoa, tờ giấy, dải ruy băng...) được mô tả bằng một hàm
 * P(u, v) → điểm 3D. Ta không rải điểm theo lưới (u, v) đều, vì như vậy chỗ
 * bề mặt bị kéo giãn sẽ thưa, chỗ bị nén sẽ dày. Thay vào đó:
 *
 *   1. Chia bề mặt thành các HÀNG (u = hằng số), khoảng cách giữa các hàng
 *      ≈ rowSpacing tính theo độ dài thật trên bề mặt.
 *   2. Trên mỗi hàng, đi dọc theo v với bước rất nhỏ, cộng dồn độ dài cung;
 *      cứ đủ `spacing` thì đặt một hạt (lấy mẫu theo độ dài cung).
 *   3. Pháp tuyến n = ∂P/∂u × ∂P/∂v (sai phân hữu hạn) dùng cho chiếu sáng.
 *   4. Nơi các hàng bị dồn sát nhau (ví dụ gần tâm hoa), bỏ bớt điểm ngẫu
 *      nhiên theo tỉ lệ để mật độ trên mặt luôn đều.
 */
import type { Rng } from './random';
import { V3, vec, set, sub, cross, normalize, dist, lerpV, copy, len } from './math';

export type SurfaceFn = (u: number, v: number, out: V3) => unknown;
export type CurveFn = (v: number, out: V3) => unknown;

export interface SurfacePoint {
  u: number;
  v: number;
  /** vị trí thế giới */
  p: V3;
  /** pháp tuyến đơn vị (theo chiều ∂P/∂u × ∂P/∂v) */
  n: V3;
  row: number;
  rows: number;
}

export interface SurfaceOptions {
  u: [number, number];
  v: [number, number];
  /** khoảng cách giữa hai hạt liên tiếp trên một hàng (đơn vị thế giới) */
  spacing: number;
  /** khoảng cách giữa hai hàng (mặc định = spacing) */
  rowSpacing?: number;
  /** cắt tỉa: trả về false để bỏ điểm (mép giấy, khía chữ V của ruy băng...) */
  keep?: (u: number, v: number) => boolean;
  /** bỏ bớt điểm nơi các hàng bị dồn sát nhau */
  thin?: boolean;
  /** xê dịch ngẫu nhiên trong mặt phẳng tiếp tuyến (0..0.5) để hạt không xếp thành lưới cứng */
  jitter?: number;
  rng: Rng;
}

const P = vec();
const Q = vec();
const A = vec();
const B = vec();
const C = vec();
const N = vec();
const out: SurfacePoint = { u: 0, v: 0, p: vec(), n: vec(), row: 0, rows: 0 };

/** Độ dài polyline của đường v ↦ fn(u, v) (hoặc u ↦ fn(u, v)). */
function measure(fn: SurfaceFn, u0: number, u1: number, v: number, alongU: boolean, steps: number): number {
  let L = 0;
  if (alongU) fn(u0, v, P);
  else fn(v, u0, P);
  for (let i = 1; i <= steps; i++) {
    const t = u0 + (u1 - u0) * (i / steps);
    if (alongU) fn(t, v, Q);
    else fn(v, t, Q);
    L += dist(P, Q);
    copy(P, Q);
  }
  return L;
}

export function sampleSurface(fn: SurfaceFn, o: SurfaceOptions, emit: (s: SurfacePoint) => void): void {
  const [u0, u1] = o.u;
  const [v0, v1] = o.v;
  const sp = o.spacing;
  const rs = o.rowSpacing ?? sp;
  const jit = o.jitter ?? 0.3;
  const rng = o.rng;

  // 1) Độ dài lớn nhất theo hướng u → số hàng
  let maxLu = 0;
  for (let j = 0; j <= 12; j++) {
    const v = v0 + (v1 - v0) * (j / 12);
    maxLu = Math.max(maxLu, measure(fn, u0, u1, v, true, 64));
  }
  const rows = Math.max(1, Math.round(maxLu / rs));
  const du = (u1 - u0) / rows;
  const h = du * 0.25;
  out.rows = rows;

  for (let r = 0; r < rows; r++) {
    const u = u0 + (r + 0.5) * du;
    // 2) Độ dài của hàng này
    const L = measure(fn, v0, v1, u, false, 96);
    if (L < sp * 0.25) continue;
    const fine = Math.min(80000, Math.max(24, Math.ceil((L / sp) * 3)));

    // 3) Đi dọc hàng, đặt hạt mỗi khi đủ `sp`
    let acc = 0;
    let next = rng.next() * sp;
    fn(u, v0, P);
    let vPrev = v0;
    for (let i = 1; i <= fine; i++) {
      const v = v0 + (v1 - v0) * (i / fine);
      fn(u, v, Q);
      const seg = dist(P, Q);
      while (seg > 0 && acc + seg >= next) {
        const t = (next - acc) / seg;
        const vs = vPrev + (v - vPrev) * t;
        next += sp;
        if (o.keep && !o.keep(u, vs)) continue;

        lerpV(out.p, P, Q, t);
        sub(A, Q, P); // ∂P/∂v (chỉ cần hướng)
        fn(u + h, vs, B);
        fn(u - h, vs, C);
        sub(B, B, C); // ∂P/∂u · 2h
        const rowGap = (len(B) / (2 * h)) * du; // khoảng cách thật giữa hai hàng tại đây
        if (o.thin && rowGap < rs && rng.next() > rowGap / rs) continue;

        cross(N, B, A);
        normalize(out.n, N);
        if (jit > 0) {
          normalize(A, A);
          normalize(B, B);
          const ja = (rng.next() - 0.5) * 2 * jit * sp;
          const jb = (rng.next() - 0.5) * 2 * jit * Math.min(rowGap, rs);
          set(out.p, out.p.x + A.x * ja + B.x * jb, out.p.y + A.y * ja + B.y * jb, out.p.z + A.z * ja + B.z * jb);
        }
        out.u = u;
        out.v = vs;
        out.row = r;
        emit(out);
      }
      acc += seg;
      copy(P, Q);
      vPrev = v;
    }
  }
}

export interface CurvePoint {
  v: number;
  p: V3;
  /** tiếp tuyến đơn vị */
  t: V3;
}

const cOut: CurvePoint = { v: 0, p: vec(), t: vec() };

/** Rải điểm cách đều nhau dọc một đường cong (cuống, nhị hoa, mép giấy...). */
export function sampleCurve(fn: CurveFn, v0: number, v1: number, spacing: number, rng: Rng, emit: (c: CurvePoint) => void): void {
  let L = 0;
  fn(v0, P);
  for (let i = 1; i <= 128; i++) {
    fn(v0 + (v1 - v0) * (i / 128), Q);
    L += dist(P, Q);
    copy(P, Q);
  }
  const fine = Math.min(40000, Math.max(16, Math.ceil((L / spacing) * 4)));
  let acc = 0;
  let next = rng.next() * spacing;
  fn(v0, P);
  let vPrev = v0;
  for (let i = 1; i <= fine; i++) {
    const v = v0 + (v1 - v0) * (i / fine);
    fn(v, Q);
    const seg = dist(P, Q);
    while (seg > 0 && acc + seg >= next) {
      const t = (next - acc) / seg;
      lerpV(cOut.p, P, Q, t);
      sub(cOut.t, Q, P);
      normalize(cOut.t, cOut.t);
      cOut.v = vPrev + (v - vPrev) * t;
      emit(cOut);
      next += spacing;
    }
    acc += seg;
    copy(P, Q);
    vPrev = v;
  }
}

/**
 * Rải điểm theo dạng LƯỚI (cho voan/lưới): chỉ đặt hạt trên hai họ đường
 * u = const và v = const, cách nhau `cell`. Giữa các ô để trống → nhìn xuyên được.
 */
export function sampleNet(
  fn: SurfaceFn,
  o: { u: [number, number]; v: [number, number]; spacing: number; cell: number; keep?: (u: number, v: number) => boolean; rng: Rng },
  emit: (s: SurfacePoint) => void,
): void {
  sampleSurface(fn, { u: o.u, v: o.v, spacing: o.spacing, rowSpacing: o.cell, keep: o.keep, rng: o.rng, jitter: 0.12 }, emit);
  const swapped: SurfaceFn = (a, b, res) => fn(b, a, res);
  const keepSwapped = o.keep ? (a: number, b: number) => o.keep!(b, a) : undefined;
  sampleSurface(swapped, { u: o.v, v: o.u, spacing: o.spacing, rowSpacing: o.cell, keep: keepSwapped, rng: o.rng, jitter: 0.12 }, (s) => {
    const tu = s.u;
    s.u = s.v;
    s.v = tu;
    emit(s);
  });
}
