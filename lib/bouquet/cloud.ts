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
 *
 * TIẾT KIỆM BỘ NHỚ: mỗi hạt chỉ chiếm 20 byte (thay vì 43 byte nếu dùng float cho mọi thứ):
 *   position Int16×3 chuẩn hoá theo POS_SCALE (sai số 0,1 mm), normal Int8×3, color Uint8×3,
 *   size Uint8 (theo SIZE_SCALE), delay Uint16 (theo DELAY_SCALE), scatter Int8×3, rand Uint8, mat Uint8.
 * GPU tự đổi về số thực khi đọc (attribute "normalized"); shader nhân lại với thang đo tương ứng.
 */
import type { Rng } from './random';
import type { V3 } from './math';
import type { RGB } from './color';
import { clamp } from './math';
import { BUILD_START, BUILD_SPAN } from './timeline';

export const MAT = { petal: 0, leaf: 1, paper: 2, satin: 3, net: 4, stem: 5 } as const;
export type Mat = (typeof MAT)[keyof typeof MAT];

/** |x|, |y|, |z| của mọi hạt ≤ POS_SCALE (đơn vị thế giới) */
export const POS_SCALE = 4;
/** kích thước hạt lớn nhất (đơn vị thế giới) */
export const SIZE_SCALE = 0.04;
/** thời điểm cất cánh lớn nhất (giây) */
export const DELAY_SCALE = 10;

export interface CloudData {
  count: number;
  position: Int16Array;
  normal: Int8Array;
  color: Uint8Array;
  size: Uint8Array;
  delay: Uint16Array;
  scatter: Int8Array;
  rand: Uint8Array;
  mat: Uint8Array;
}

type Packed = Int16Array | Int8Array | Uint8Array | Uint16Array;

export class CloudBuilder {
  count = 0;
  private cap = 0;
  position = new Int16Array(0);
  normal = new Int8Array(0);
  color = new Uint8Array(0);
  size = new Uint8Array(0);
  delay = new Uint16Array(0);
  scatter = new Int8Array(0);
  rand = new Uint8Array(0);
  mat = new Uint8Array(0);

  /** Thứ tự dựng T ∈ [0,1] của một điểm, đổi theo từng bộ phận. */
  timing: (p: V3) => number = () => 0;
  /** Độ ngẫu nhiên cộng thêm vào T để hạt không cất cánh cùng lúc. */
  jitter = 0.03;

  /** capacity: ước lượng số hạt — cấp phát đúng cỡ ngay từ đầu, tránh phải nhân đôi rồi sao chép. */
  constructor(
    private rng: Rng,
    capacity = 1 << 18,
  ) {
    this.grow(capacity);
  }

  private grow(cap: number) {
    const n = this.count;
    const re = <T extends Packed>(a: T, k: number, make: (len: number) => T): T => {
      const b = make(cap * k);
      b.set(a.subarray(0, n * k));
      return b;
    };
    this.position = re(this.position, 3, (l) => new Int16Array(l));
    this.normal = re(this.normal, 3, (l) => new Int8Array(l));
    this.color = re(this.color, 3, (l) => new Uint8Array(l));
    this.size = re(this.size, 1, (l) => new Uint8Array(l));
    this.delay = re(this.delay, 1, (l) => new Uint16Array(l));
    this.scatter = re(this.scatter, 3, (l) => new Int8Array(l));
    this.rand = re(this.rand, 1, (l) => new Uint8Array(l));
    this.mat = re(this.mat, 1, (l) => new Uint8Array(l));
    this.cap = cap;
  }

  push(p: V3, n: V3, c: RGB, size: number, mat: Mat, order?: number): void {
    // ước lượng thiếu → nới thêm 30% (không nhân đôi để khỏi phí bộ nhớ)
    if (this.count >= this.cap) this.grow(Math.ceil(this.cap * 1.3) + 1024);
    const i = this.count++;
    const i3 = i * 3;
    const rng = this.rng;
    const q16 = (v: number) => Math.round(clamp(v / POS_SCALE, -1, 1) * 32767);
    this.position[i3] = q16(p.x);
    this.position[i3 + 1] = q16(p.y);
    this.position[i3 + 2] = q16(p.z);
    this.normal[i3] = Math.round(clamp(n.x, -1, 1) * 127);
    this.normal[i3 + 1] = Math.round(clamp(n.y, -1, 1) * 127);
    this.normal[i3 + 2] = Math.round(clamp(n.z, -1, 1) * 127);
    this.color[i3] = Math.round(clamp(c[0]) * 255);
    this.color[i3 + 1] = Math.round(clamp(c[1]) * 255);
    this.color[i3 + 2] = Math.round(clamp(c[2]) * 255);
    this.size[i] = Math.round(clamp(size / SIZE_SCALE) * 255);
    const T = (order ?? this.timing(p)) + (rng.next() - 0.5) * this.jitter;
    const delay = BUILD_START + clamp(T, 0, 1.05) * BUILD_SPAN;
    this.delay[i] = Math.round(clamp(delay / DELAY_SCALE) * 65535);
    // N(0,1) cắt ở ±3σ rồi chuẩn hoá về [-1, 1]
    this.scatter[i3] = Math.round(clamp(rng.normal() / 3, -1, 1) * 127);
    this.scatter[i3 + 1] = Math.round(clamp(rng.normal() / 3, -1, 1) * 127);
    this.scatter[i3 + 2] = Math.round(clamp(rng.normal() / 3, -1, 1) * 127);
    this.rand[i] = Math.floor(rng.next() * 256);
    this.mat[i] = mat;
  }

  /** Trả về các "khung nhìn" (subarray) đúng số hạt — không sao chép thêm lần nào. */
  finish(): CloudData {
    const n = this.count;
    return {
      count: n,
      position: this.position.subarray(0, n * 3),
      normal: this.normal.subarray(0, n * 3),
      color: this.color.subarray(0, n * 3),
      size: this.size.subarray(0, n),
      delay: this.delay.subarray(0, n),
      scatter: this.scatter.subarray(0, n * 3),
      rand: this.rand.subarray(0, n),
      mat: this.mat.subarray(0, n),
    };
  }
}
