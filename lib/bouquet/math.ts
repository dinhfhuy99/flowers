/**
 * Toán vector tối giản.
 *
 * Mọi hàm đều ghi kết quả vào tham số `out` để không cấp phát object mới
 * trong các vòng lặp nóng (mỗi lần dựng bó hoa có hàng trăm nghìn điểm).
 */
export type V3 = { x: number; y: number; z: number };

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export const vec = (x = 0, y = 0, z = 0): V3 => ({ x, y, z });

export function set(o: V3, x: number, y: number, z: number): V3 {
  o.x = x;
  o.y = y;
  o.z = z;
  return o;
}

export const copy = (o: V3, a: V3) => set(o, a.x, a.y, a.z);
export const add = (o: V3, a: V3, b: V3) => set(o, a.x + b.x, a.y + b.y, a.z + b.z);
export const sub = (o: V3, a: V3, b: V3) => set(o, a.x - b.x, a.y - b.y, a.z - b.z);
export const scale = (o: V3, a: V3, s: number) => set(o, a.x * s, a.y * s, a.z * s);
/** o = a + b * s */
export const addScaled = (o: V3, a: V3, b: V3, s: number) =>
  set(o, a.x + b.x * s, a.y + b.y * s, a.z + b.z * s);
export const dot = (a: V3, b: V3) => a.x * b.x + a.y * b.y + a.z * b.z;
/** Tích có hướng. An toàn khi `o` trùng với `a` hoặc `b`. */
export const cross = (o: V3, a: V3, b: V3) =>
  set(o, a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
export const len = (a: V3) => Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);

export function dist(a: V3, b: V3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function normalize(o: V3, a: V3): V3 {
  const l = len(a);
  return l > 1e-12 ? scale(o, a, 1 / l) : set(o, 0, 1, 0);
}

export const lerpV = (o: V3, a: V3, b: V3, t: number) =>
  set(o, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);

export const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Giống smoothstep của GLSL. */
export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

/** Phép mod luôn dương (giống np.mod), dùng cho góc âm. */
export const fmod = (a: number, n: number) => ((a % n) + n) % n;

/** Đường cong Bézier bậc 2 tại t (ghi vào out). */
export function bezier2(o: V3, p0: V3, p1: V3, p2: V3, t: number): V3 {
  const a = (1 - t) * (1 - t);
  const b = 2 * (1 - t) * t;
  const c = t * t;
  return set(o, a * p0.x + b * p1.x + c * p2.x, a * p0.y + b * p1.y + c * p2.y, a * p0.z + b * p1.z + c * p2.z);
}

/** Đạo hàm Bézier bậc 2 tại t (hướng tiếp tuyến, chưa chuẩn hoá). */
export function bezier2Tangent(o: V3, p0: V3, p1: V3, p2: V3, t: number): V3 {
  const a = 2 * (1 - t);
  const b = 2 * t;
  return set(
    o,
    a * (p1.x - p0.x) + b * (p2.x - p1.x),
    a * (p1.y - p0.y) + b * (p2.y - p1.y),
    a * (p1.z - p0.z) + b * (p2.z - p1.z),
  );
}

/** Một vector đơn vị bất kỳ vuông góc với n. */
export function anyPerpendicular(o: V3, n: V3): V3 {
  const helper = Math.abs(n.y) < 0.9 ? vec(0, 1, 0) : vec(1, 0, 0);
  cross(o, helper, n);
  return normalize(o, o);
}

/**
 * Hệ trục cục bộ: gốc `o`, ba trục trực chuẩn `x, y, z` và hệ số tỉ lệ `s`.
 * Mỗi bông hoa / chiếc lá được dựng trong toạ độ riêng của nó (trục y là
 * hướng bông hoa nhìn ra), rồi đặt vào bó hoa bằng Frame.
 */
export class Frame {
  constructor(
    public o: V3,
    public x: V3,
    public y: V3,
    public z: V3,
    public s = 1,
  ) {}

  /** Trục y = axis; x, z vuông góc với nó và được xoay quanh axis một góc spin. */
  static fromAxis(o: V3, axis: V3, spin = 0, s = 1): Frame {
    const y = normalize(vec(), axis);
    const x0 = anyPerpendicular(vec(), y);
    const z0 = cross(vec(), x0, y);
    const c = Math.cos(spin);
    const sn = Math.sin(spin);
    const x = vec(x0.x * c + z0.x * sn, x0.y * c + z0.y * sn, x0.z * c + z0.z * sn);
    const z = vec(z0.x * c - x0.x * sn, z0.y * c - x0.y * sn, z0.z * c - x0.z * sn);
    return new Frame(o, x, y, z, s);
  }

  /** Trục y chính xác, trục z lấy gần đúng theo zHint (được trực giao hoá). */
  static fromYZ(o: V3, yAxis: V3, zHint: V3, s = 1): Frame {
    const y = normalize(vec(), yAxis);
    const z = addScaled(vec(), zHint, y, -dot(zHint, y));
    if (len(z) < 1e-6) anyPerpendicular(z, y);
    normalize(z, z);
    const x = cross(vec(), y, z);
    return new Frame(o, x, y, z, s);
  }

  /** Điểm cục bộ (lx, ly, lz) → toạ độ thế giới. */
  point(out: V3, lx: number, ly: number, lz: number): V3 {
    const s = this.s;
    return set(
      out,
      this.o.x + s * (this.x.x * lx + this.y.x * ly + this.z.x * lz),
      this.o.y + s * (this.x.y * lx + this.y.y * ly + this.z.y * lz),
      this.o.z + s * (this.x.z * lx + this.y.z * ly + this.z.z * lz),
    );
  }

  /** Hướng cục bộ → hướng thế giới (không tịnh tiến, không tỉ lệ). */
  dir(out: V3, lx: number, ly: number, lz: number): V3 {
    return set(
      out,
      this.x.x * lx + this.y.x * ly + this.z.x * lz,
      this.x.y * lx + this.y.y * ly + this.z.y * lz,
      this.x.z * lx + this.y.z * ly + this.z.z * lz,
    );
  }
}
