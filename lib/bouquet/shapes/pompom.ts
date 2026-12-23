/**
 * CÚC PINGPONG (bông tím lớn ở giữa ảnh) — một quả cầu kết từ hàng trăm cánh nhỏ.
 *
 *   1. Tâm các cánh nhỏ xếp theo XOẮN ỐC FIBONACCI (góc vàng 137.5°) — đúng quy luật
 *      phyllotaxis của hoa cúc thật, nên nhìn gần thấy các đường xoắn đặc trưng.
 *   2. Rải hạt lên mặt cầu; với mỗi hạt tìm cánh gần nhất, khoảng cách d tới tâm cánh
 *      cho ra "độ phồng" bump = 1 − k·d².
 *   3. Đẩy hạt ra ngoài theo bump (khối từng cánh) và tô màu: khe tối, đỉnh cánh sáng.
 */
import { MAT, type CloudBuilder } from '../cloud';
import { Frame, type V3, vec, set, smoothstep, mix, TAU, DEG } from '../math';
import { type RGB, mixRGB, scaleRGB } from '../color';
import { sampleSurface } from '../sampler';
import type { Rng } from '../random';
import type { PomPalette } from '../palette';

export interface PompomOptions {
  frame: Frame; // gốc = tâm quả cầu, s = bán kính
  palette: PomPalette;
  spacing: number;
  rng: Rng;
  petals?: number;
  /** chỏm cầu tính từ trục bông (độ) — phần sau dính cành nên không cần */
  capDeg?: number;
}

export function buildPompom(b: CloudBuilder, o: PompomOptions): void {
  const thetaMax = (o.capDeg ?? 120) * DEG;
  const N = o.petals ?? 230;
  const golden = Math.PI * (3 - Math.sqrt(5));
  const oneMinusCos = 1 - Math.cos(thetaMax);
  const cx = new Float32Array(N);
  const cy = new Float32Array(N);
  const cz = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const ct = 1 - ((i + 0.5) / N) * oneMinusCos;
    const st = Math.sqrt(Math.max(0, 1 - ct * ct));
    const ph = i * golden;
    cx[i] = st * Math.cos(ph);
    cy[i] = ct;
    cz[i] = st * Math.sin(ph);
  }
  const petalAng = Math.sqrt((TAU * oneMinusCos) / N); // ~ góc giữa hai cánh kề nhau
  const indexOf = (theta: number) => ((1 - Math.cos(theta)) / oneMinusCos) * N - 0.5;

  const pal = o.palette;
  const col: RGB = [0, 0, 0];
  const P = vec();
  const Nw = vec();
  const fn = (th: number, ph: number, out: V3) =>
    o.frame.point(out, Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph));

  sampleSurface(fn, { u: [0.02, thetaMax], v: [0, TAU], spacing: o.spacing, thin: true, rng: o.rng, jitter: 0.4 }, (s) => {
    const th = s.u;
    const ph = s.v;
    const lx = Math.sin(th) * Math.cos(ph);
    const ly = Math.cos(th);
    const lz = Math.sin(th) * Math.sin(ph);
    // chỉ dò các cánh có góc θ gần với điểm đang xét (mảng đã sắp theo θ)
    const i0 = Math.max(0, Math.floor(indexOf(Math.max(0, th - 2.2 * petalAng))));
    const i1 = Math.min(N - 1, Math.ceil(indexOf(Math.min(thetaMax, th + 2.2 * petalAng))));
    let best = -1;
    for (let i = i0; i <= i1; i++) {
      const d = lx * cx[i] + ly * cy[i] + lz * cz[i];
      if (d > best) best = d;
    }
    const d = Math.acos(Math.min(1, best)) / petalAng;
    const bump = Math.max(0, 1 - 2.6 * d * d);
    const lift = (0.1 * Math.sqrt(bump) - 0.045) * o.frame.s;
    o.frame.dir(Nw, lx, ly, lz);
    set(P, s.p.x + Nw.x * lift, s.p.y + Nw.y * lift, s.p.z + Nw.z * lift);

    mixRGB(pal.deep, pal.body, smoothstep(0.0, 0.55, bump), col);
    mixRGB(col, pal.tip, smoothstep(0.6, 1.0, bump) * 0.7, col);
    // phần gần cuống (θ lớn) khuất sáng
    scaleRGB(col, mix(1, 0.6, smoothstep(70 * DEG, thetaMax, th)), col);
    b.push(P, Nw, col, o.spacing, MAT.petal);
  });
}
