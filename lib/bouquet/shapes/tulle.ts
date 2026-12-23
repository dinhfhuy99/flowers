/**
 * VOAN LƯỚI trắng quanh cổ bó hoa.
 *
 * Voan là vải lưới nên chỉ đặt hạt trên các SỢI LƯỚI (hai họ đường u = const, v = const),
 * giữa các ô bỏ trống → nhìn xuyên qua được như voan thật. Mép voan (viền) dày và sáng hơn.
 *   • Váy voan: rủ từ cổ xuống, loe ra, gấu lượn sóng.
 *   • Các "bồng" voan: dải lưới uốn thành vòng như vòng nơ khổng lồ ở hai bên cổ.
 */
import { MAT, type CloudBuilder } from '../cloud';
import { type V3, vec, set, smoothstep, mix, DEG, TAU, Frame } from '../math';
import { sampleNet, sampleCurve } from '../sampler';
import type { Rng } from '../random';
import { TULLE } from '../palette';

const CELL = 0.024;
const NET_SIZE = 0.6;

export function buildTulleSkirt(b: CloudBuilder, spacing: number, rng: Rng): void {
  const hemAt = (ph: number) => 0.47 + 0.07 * Math.sin(3 * ph + 0.5) + 0.05 * Math.sin(7 * ph + 1.3);
  const fn = (s: number, ph: number, out: V3) => {
    const R = mix(0.2, hemAt(ph), Math.pow(s, 0.8)) * (1 + 0.1 * s * Math.sin(9 * ph + 2 * s));
    const y = 0.12 - s * (0.8 + 0.06 * Math.sin(5 * ph));
    return set(out, R * Math.cos(ph), y, R * Math.sin(ph));
  };
  sampleNet(fn, { u: [0, 1], v: [0, TAU], spacing, cell: CELL, rng }, (s) => {
    b.push(s.p, s.n, TULLE.net, spacing * NET_SIZE, MAT.net);
  });
  // viền gấu: 2 đường sát nhau
  for (const s0 of [1, 0.985]) {
    sampleCurve((ph, out) => fn(s0, ph, out), 0, TAU, spacing * 0.6, rng, (c) => {
      b.push(c.p, c.t, TULLE.hem, spacing * 0.9, MAT.net);
    });
  }
}

export interface TulleLoopSpec {
  /** phương vị của hướng vòng chĩa ra (độ) */
  phi: number;
  /** góc ngẩng lên (+) / chúc xuống (−) của vòng (độ) */
  elev: number;
  /** độ dài vòng */
  length: number;
  /** độ phồng (khoảng cách hai lớp trước/sau) */
  depth: number;
  /** bề rộng dải voan */
  width: number;
  /** độ cao điểm gốc */
  y: number;
}

/**
 * Một vòng voan: dải lưới đi từ cổ ra xa rồi vòng về (ống dẹt).
 * τ ∈ [0,1] quanh vòng, w ∈ [−1,1] ngang dải.
 */
export function buildTulleLoop(b: CloudBuilder, spec: TulleLoopSpec, spacing: number, rng: Rng): void {
  const phi = spec.phi * DEG;
  const el = spec.elev * DEG;
  const out = vec(Math.cos(phi) * Math.cos(el), Math.sin(el), Math.sin(phi) * Math.cos(el));
  // gốc vòng voan nằm ngoài chân giấy (giấy bó ở ρ≈0.17) → voan phủ lên trước giấy như ảnh
  const anchor = vec(Math.cos(phi) * 0.25, spec.y, Math.sin(phi) * 0.25);
  // trục y của frame = hướng vòng chĩa ra, trục z gợi ý = thẳng đứng (bề rộng dải theo chiều đứng)
  const F = Frame.fromYZ(anchor, out, vec(0, 1, 0));
  const fn = (w: number, tau: number, res: V3) => {
    const th = tau * TAU;
    // mặt cắt tròn trịa hơn (sin^0.7) để vòng voan phồng như bị bóp lại ở cổ
    const along = (spec.length * (1 - Math.cos(th))) / 2;
    const dep = (spec.depth * Math.sign(Math.sin(th)) * Math.pow(Math.abs(Math.sin(th)), 0.7)) / 2;
    const wid = spec.width * Math.pow(Math.sin(th / 2), 0.6) * 0.5 * (1 - 0.15 * w * w);
    const ruffle = 0.03 * Math.sin(th * 3 + w * 2.5) + 0.02 * Math.sin(w * 7 + th * 2);
    // frame: y = ra ngoài, x = ngang (vuông góc), z = đứng
    return F.point(res, dep + ruffle, along, w * wid + 0.025 * Math.sin(th * 5 + w * 3));
  };
  sampleNet(fn, { u: [-1, 1], v: [0, 1], spacing, cell: CELL, rng }, (s) => {
    b.push(s.p, s.n, TULLE.net, spacing * NET_SIZE, MAT.net);
  });
  for (const w of [-1, 1]) {
    sampleCurve((tau, res) => fn(w, tau, res), 0, 1, spacing * 0.6, rng, (c) => {
      b.push(c.p, c.t, TULLE.hem, spacing * 0.9, MAT.net);
    });
  }
}

/** Thứ tự dựng cho voan: từ dưới lên. */
export const tulleOrder = (p: V3) => mix(0.08, 0.2, smoothstep(-0.8, 0.35, p.y));
