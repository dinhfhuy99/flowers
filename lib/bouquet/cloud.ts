/**
 * Bộ gom điểm: mỗi hạt của bó hoa có các thuộc tính
 *   position  — vị trí đích trên bó hoa
 *   normal    — pháp tuyến bề mặt (chiếu sáng)
 *   color     — màu gốc (sRGB, đã nhân sẵn "ambient occlusion")
 *   size      — đường kính hạt (đơn vị thế giới)
 *   delay     — thời điểm cất cánh (giây) trong hiệu ứng lắp ráp
 *   scatter   — 3 số ~N(0,1): hạt xuất phát toả quanh con bướm
 *   rand      — số ngẫu nhiên [0,1): lấp lánh, thời gian bay
 *   mat       — loại vật liệu (cánh hoa, lá, giấy, lụa, lưới, cuống)
 * Dữ liệu được lưu thẳng vào typed array để đẩy lên GPU không cần chuyển đổi.
 */
import type { Rng } from './random';
import type { V3 } from './math';
import type { RGB } from './color';
import { clamp } from './math';
import { BUILD_START, BUILD_SPAN } from './timeline';

export const MAT = { petal: 0, leaf: 1, paper: 2, satin: 3, net: 4, stem: 5 } as const;
export type Mat = (typeof MAT)[keyof typeof MAT];

export interface CloudData {
  count: number;
  position: Float32Array;
  normal: Int8Array;
  color: Uint8Array;
  size: Float32Array;
  delay: Float32Array;
  scatter: Float32Array;
  rand: Float32Array;
  mat: Uint8Array;
}

export class CloudBuilder {
  count = 0;
  private cap = 0;
  position = new Float32Array(0);
  normal = new Int8Array(0);
  color = new Uint8Array(0);
  size = new Float32Array(0);
  delay = new Float32Array(0);
  scatter = new Float32Array(0);
  rand = new Float32Array(0);
  mat = new Uint8Array(0);

  /** Thứ tự dựng T ∈ [0,1] của một điểm, đổi theo từng bộ phận. */
  timing: (p: V3) => number = () => 0;
  /** Độ ngẫu nhiên cộng thêm vào T để hạt không cất cánh cùng lúc. */
  jitter = 0.03;

  constructor(
    private rng: Rng,
    capacity = 1 << 18,
  ) {
    this.grow(capacity);
  }

  private grow(cap: number) {
    const n = this.count;
    const re = <T extends Float32Array | Int8Array | Uint8Array>(a: T, k: number, make: (len: number) => T): T => {
      const b = make(cap * k);
      b.set(a.subarray(0, n * k));
      return b;
    };
    this.position = re(this.position, 3, (l) => new Float32Array(l));
    this.normal = re(this.normal, 3, (l) => new Int8Array(l));
    this.color = re(this.color, 3, (l) => new Uint8Array(l));
    this.size = re(this.size, 1, (l) => new Float32Array(l));
    this.delay = re(this.delay, 1, (l) => new Float32Array(l));
    this.scatter = re(this.scatter, 3, (l) => new Float32Array(l));
    this.rand = re(this.rand, 1, (l) => new Float32Array(l));
    this.mat = re(this.mat, 1, (l) => new Uint8Array(l));
    this.cap = cap;
  }

  push(p: V3, n: V3, c: RGB, size: number, mat: Mat, order?: number): void {
    if (this.count >= this.cap) this.grow(this.cap * 2);
    const i = this.count++;
    const i3 = i * 3;
    const rng = this.rng;
    this.position[i3] = p.x;
    this.position[i3 + 1] = p.y;
    this.position[i3 + 2] = p.z;
    this.normal[i3] = Math.round(clamp(n.x, -1, 1) * 127);
    this.normal[i3 + 1] = Math.round(clamp(n.y, -1, 1) * 127);
    this.normal[i3 + 2] = Math.round(clamp(n.z, -1, 1) * 127);
    this.color[i3] = Math.round(clamp(c[0]) * 255);
    this.color[i3 + 1] = Math.round(clamp(c[1]) * 255);
    this.color[i3 + 2] = Math.round(clamp(c[2]) * 255);
    this.size[i] = size;
    const T = (order ?? this.timing(p)) + (rng.next() - 0.5) * this.jitter;
    this.delay[i] = BUILD_START + clamp(T, 0, 1.05) * BUILD_SPAN;
    this.scatter[i3] = rng.normal();
    this.scatter[i3 + 1] = rng.normal();
    this.scatter[i3 + 2] = rng.normal();
    this.rand[i] = rng.next();
    this.mat[i] = mat;
  }

  finish(): CloudData {
    const n = this.count;
    return {
      count: n,
      position: this.position.slice(0, n * 3),
      normal: this.normal.slice(0, n * 3),
      color: this.color.slice(0, n * 3),
      size: this.size.slice(0, n),
      delay: this.delay.slice(0, n),
      scatter: this.scatter.slice(0, n * 3),
      rand: this.rand.slice(0, n),
      mat: this.mat.slice(0, n),
    };
  }
}
