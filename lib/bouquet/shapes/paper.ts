/**
 * GIẤY GÓI kiểu Hàn: nhiều tờ giấy trắng xếp vòng quanh bó hoa như vương miện.
 *
 * Mỗi tờ giấy được mô tả trong toạ độ trụ quanh trục bó hoa (ρ = bán kính, φ = phương vị, y = cao):
 *   • "Sống" tờ giấy là đường Bézier bậc 2 trong mặt phẳng (ρ, y): chân gom sát cổ bó hoa,
 *     phình ra ôm lấy vòm hoa, rồi dựng lên tới đỉnh.
 *   • Bề ngang trải theo cung tròn bán kính ρ (tờ giấy uốn cong quanh bó hoa),
 *     hẹp ở chân (giấy bị bó lại) và rộng ở đỉnh.
 *   • Gập chữ V dọc giữa tờ + gợn nhẹ; mép trên cắt xéo → góc giấy nhọn chĩa lên như trong ảnh.
 */
import { MAT, type CloudBuilder } from '../cloud';
import { type V3, set, smoothstep, mix, DEG } from '../math';
import { type RGB, mixRGB, scaleRGB } from '../color';
import { sampleSurface } from '../sampler';
import type { Rng } from '../random';
import { PAPER, SLEEVE } from '../palette';

export interface SheetSpec {
  /** phương vị (độ). 90 = chính diện (+z), −90 = phía sau, 0 = bên phải, 180 = bên trái */
  phi: number;
  /** (ρ, y) của mép trên */
  tip: [number, number];
  /** bề rộng mép trên */
  width: number;
  /** mép trên cắt xéo (−0.4..0.4) */
  tilt?: number;
  base?: [number, number];
  /** độ phình của sống giấy ra ngoài (0 = thẳng từ cổ tới đỉnh, 0.3 = ôm vòng ra ngoài vòm hoa) */
  bulge?: number;
  /**
   * Xoay mặt tờ giấy về phía trước (0..1). Giấy gói kiểu Hàn xếp như cánh hoa khổng lồ:
   * các tờ hai bên quay MẶT về phía người xem chứ không quay mép.
   */
  face?: number;
  fold?: number;
}

export function buildSheet(b: CloudBuilder, spec: SheetSpec, spacing: number, rng: Rng): void {
  const phi = spec.phi * DEG;
  const [r0, y0] = spec.base ?? [0.17, 0.14];
  const [r2, y2] = spec.tip;
  // điểm điều khiển = trung điểm dây cung + pháp tuyến hướng ra ngoài × bulge
  const cl = Math.hypot(r2 - r0, y2 - y0) || 1;
  const bulge = spec.bulge ?? 0.1;
  const r1 = (r0 + r2) / 2 + ((y2 - y0) / cl) * bulge;
  const y1 = (y0 + y2) / 2 - ((r2 - r0) / cl) * bulge;
  const fold = spec.fold ?? rng.range(0.2, 0.34);
  const tilt = spec.tilt ?? 0;
  const phase = rng.next() * 6;
  const half = spec.width / 2;

  // hướng pháp tuyến mong muốn (nằm ngang) = hướng bán kính + face × hướng ra trước (+z)
  const cx = Math.cos(phi);
  const cz = Math.sin(phi) + (spec.face ?? 0);
  const cl2 = Math.hypot(cx, cz) || 1;
  // bề ngang tờ giấy: vuông góc với pháp tuyến đó, cùng chiều với tiếp tuyến vòng tròn
  const ax = -cz / cl2;
  const az = cx / cl2;
  const S = { x: 0, y: 0, z: 0 };
  const T = { x: 0, y: 0, z: 0 };

  const fn = (bb: number, a: number, out: V3) => {
    const ib = 1 - bb;
    const rho = ib * ib * r0 + 2 * ib * bb * r1 + bb * bb * r2;
    const y = ib * ib * y0 + 2 * ib * bb * y1 + bb * bb * y2;
    const dr = 2 * (ib * (r1 - r0) + bb * (r2 - r1));
    const dy = 2 * (ib * (y1 - y0) + bb * (y2 - y1));
    set(S, rho * Math.cos(phi), y, rho * Math.sin(phi));
    set(T, dr * Math.cos(phi), dy, dr * Math.sin(phi));
    // pháp tuyến tờ giấy = T × A (hướng ra ngoài)
    let nx = T.y * az;
    let ny = T.z * ax - T.x * az;
    let nz = -T.y * ax;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl;
    ny /= nl;
    nz /= nl;
    const w = half * mix(0.25, 1, smoothstep(0, 0.55, bb));
    const across = a * w;
    // gập chữ V + uốn cong ôm bó hoa + gợn nhẹ
    const off =
      (-fold * Math.abs(a) * w - 0.55 * across * across) * smoothstep(0, 0.35, bb) + 0.03 * Math.sin(a * 2.7 + phase) * bb;
    return set(out, S.x + ax * across + nx * off, S.y + ny * off, S.z + az * across + nz * off);
  };
  // mép trên cắt xéo: góc bên có tilt cao hơn
  const topAt = (a: number) => 1 - Math.abs(tilt) * (tilt > 0 ? (1 - a) / 2 : (1 + a) / 2);

  const col: RGB = [0, 0, 0];
  sampleSurface(
    fn,
    { u: [0, 1], v: [-1, 1], spacing: spacing * 1.15, keep: (bb, a) => bb <= topAt(a), rng },
    (s) => {
      const top = topAt(s.v);
      const edge = Math.max(smoothstep(0.9, 1, Math.abs(s.v)), smoothstep(top - 0.035, top, s.u));
      mixRGB(PAPER.body, PAPER.edge, edge, col);
      // phần chân giấy bị bó lại, khuất sau voan → tối hơn
      scaleRGB(col, mix(0.72, 1, smoothstep(0.05, 0.45, s.u)), col);
      b.push(s.p, s.n, col, spacing * (1.5 + 0.15 * edge), MAT.paper);
    },
  );
}

/** Ống giấy bọc cuống phía dưới nơ: côn nhẹ, có các nếp gấp dọc, đáy cắt xéo. */
export function buildSleeve(b: CloudBuilder, spacing: number, rng: Rng): void {
  const height = 1.2;
  const fn = (s: number, ph: number, out: V3) => {
    const R = mix(0.17, 0.46, Math.pow(s, 0.85)) * (1 + 0.08 * Math.abs(Math.sin(3 * ph + 0.4)) + 0.025 * Math.sin(8 * ph));
    return set(out, R * Math.cos(ph), -0.02 - s * height, R * Math.sin(ph));
  };
  const col: RGB = [0, 0, 0];
  sampleSurface(
    fn,
    { u: [0, 1], v: [0, Math.PI * 2], spacing: spacing * 1.08, keep: (s, ph) => s <= 1 - 0.05 * (1 + Math.sin(ph)), rng },
    (q) => {
      const crease = Math.abs(Math.sin(3 * q.v + 0.4));
      mixRGB(SLEEVE.fold, SLEEVE.body, smoothstep(0.1, 0.6, crease), col);
      set(q.n, -q.n.x, -q.n.y, -q.n.z); // pháp tuyến hướng ra ngoài
      b.push(q.p, q.n, col, spacing * 1.05, MAT.paper);
    },
  );
}
