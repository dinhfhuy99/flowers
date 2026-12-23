/**
 * QUE CẮM ẢNH (photo pick) BẰNG HẠT SÁNG — một ảnh nhân vật cắt theo dáng người,
 * có VIỀN SÁNG bao quanh như sticker, gắn trên que mảnh cắm giữa các bông hoa.
 *
 * Ảnh `public/portrait.png` (nền trong suốt) được đọc qua canvas:
 *   1. Mặt nạ dáng người M = alpha ≥ 50%.
 *   2. Biến đổi khoảng cách (distance transform, 2 lượt quét chamfer) trên ảnh đã nới lề:
 *      d(p) = khoảng cách từ điểm p tới dáng người gần nhất.
 *   3. Vùng 0 < d ≤ R là VIỀN: tự động bo tròn theo dáng người, dày đều R pixel.
 *   4. Rải hạt theo lưới bước `step`: trong dáng người lấy màu ảnh, ở viền lấy màu trắng sáng
 *      (cường độ > 1 để hậu kỳ bloom toả quầng), cộng một que mảnh phía dưới.
 *   5. Mỗi hạt có "nguồn" là một hạt ngẫu nhiên trên các bông hoa → khi bấm nút, hạt bay
 *      từ hoa lên ghép thành ảnh (mặt trước, viền và que sau cùng); bấm lần nữa bay ngược về.
 * Ảnh không có nền trong suốt → tự cắt khung oval rồi vẫn thêm viền sáng.
 */
import { Rng } from './random';
import { MAT, POS_SCALE, type CloudData } from './cloud';

export interface PortraitData {
  count: number;
  /** vị trí trên tấm ảnh (đơn vị: chiều cao tấm ảnh kể cả viền = 1, gốc ở tâm) */
  offset: Float32Array;
  /** điểm xuất phát (toạ độ thế giới) — một hạt trên bông hoa */
  start: Float32Array;
  color: Uint8Array;
  /** 0 = điểm ảnh, 1 = viền sáng / que */
  glow: Float32Array;
  /** thứ tự xuất hiện 0..1 (khuôn mặt trước, viền & que sau) */
  order: Float32Array;
  rand: Float32Array;
  /** khoảng cách giữa hai hạt (đơn vị: chiều cao tấm ảnh = 1) */
  spacing: number;
}

export async function loadImageData(url: string): Promise<ImageData> {
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error('canvas 2d không khả dụng');
  g.drawImage(img, 0, 0);
  return g.getImageData(0, 0, c.width, c.height);
}

/** Distance transform chamfer 3-4 (xấp xỉ Euclid) — 2 lượt quét, O(số pixel). */
function distanceTransform(mask: Uint8Array, W: number, H: number): Float32Array {
  const INF = 1e9;
  const d = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) d[i] = mask[i] ? 0 : INF;
  const A = 1; // bước ngang/dọc
  const B = 1.4142; // bước chéo
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      let v = d[i];
      if (x > 0) v = Math.min(v, d[i - 1] + A);
      if (y > 0) {
        v = Math.min(v, d[i - W] + A);
        if (x > 0) v = Math.min(v, d[i - W - 1] + B);
        if (x < W - 1) v = Math.min(v, d[i - W + 1] + B);
      }
      d[i] = v;
    }
  }
  for (let y = H - 1; y >= 0; y--) {
    for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      let v = d[i];
      if (x < W - 1) v = Math.min(v, d[i + 1] + A);
      if (y < H - 1) {
        v = Math.min(v, d[i + W] + A);
        if (x < W - 1) v = Math.min(v, d[i + W + 1] + B);
        if (x > 0) v = Math.min(v, d[i + W - 1] + B);
      }
      d[i] = v;
    }
  }
  return d;
}

export interface PickOptions {
  /** độ dày viền so với chiều cao ảnh */
  border?: number;
  /** chiều dài que so với chiều cao tấm ảnh */
  stick?: number;
}

export function buildPortrait(img: ImageData, step: number, cloud: CloudData, o: PickOptions = {}, seed = 5): PortraitData {
  const { width: w, height: h, data } = img;
  const rng = new Rng(seed);
  const R = Math.max(4, Math.round(h * (o.border ?? 0.045)));

  // ảnh có nền trong suốt không? nếu không → mặt nạ oval
  let hasAlpha = false;
  for (let i = 3; i < data.length; i += 4 * 7) {
    if (data[i] < 250) {
      hasAlpha = true;
      break;
    }
  }
  const alphaAt = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return 0;
    if (hasAlpha) return data[(y * w + x) * 4 + 3] / 255;
    const r = Math.hypot((x - w / 2) / (w * 0.47), (y - h / 2) / (h * 0.47));
    return r < 1 ? 1 : 0;
  };

  // lưới đã nới lề R+2 pixel mỗi phía để viền không bị cắt
  const pad = R + 2;
  const W = w + 2 * pad;
  const H = h + 2 * pad;
  const mask = new Uint8Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (alphaAt(x, y) >= 0.5) mask[(y + pad) * W + x + pad] = 1;
  const dist = distanceTransform(mask, W, H);

  const offs: number[] = [];
  const cols: number[] = [];
  const glow: number[] = [];
  const order: number[] = [];
  const rands: number[] = [];
  const fx = pad + w * 0.48; // tâm khuôn mặt (ước lượng)
  const fy = pad + h * 0.3;
  const maxD = Math.hypot(W, H) * 0.7;
  const push = (gx: number, gy: number, r: number, g: number, b: number, gl: number, ord: number) => {
    offs.push((gx - W / 2) / H, (H / 2 - gy) / H);
    cols.push(r, g, b);
    glow.push(gl);
    order.push(Math.min(1, ord));
    rands.push(rng.next());
  };

  for (let y = step / 2; y < H; y += step) {
    for (let x = step / 2; x < W; x += step) {
      const jx = x + (rng.next() - 0.5) * step * 0.5;
      const jy = y + (rng.next() - 0.5) * step * 0.5;
      const ix = Math.min(W - 1, Math.max(0, Math.round(jx)));
      const iy = Math.min(H - 1, Math.max(0, Math.round(jy)));
      const d = dist[iy * W + ix];
      if (d > R) continue;
      const ord = Math.hypot(jx - fx, jy - fy) / maxD;
      if (d === 0) {
        // trong dáng người: màu ảnh (pha trắng ở mép mềm để liền với viền)
        const sx = ix - pad;
        const sy = iy - pad;
        const k = (Math.min(h - 1, Math.max(0, sy)) * w + Math.min(w - 1, Math.max(0, sx))) * 4;
        const a = Math.min(1, alphaAt(sx, sy) * 1.6);
        const mixW = (c: number) => Math.round(255 + (c - 255) * a);
        push(jx, jy, mixW(data[k]), mixW(data[k + 1]), mixW(data[k + 2]), 0, ord * 0.75 + rng.next() * 0.08);
      } else {
        // viền sáng: trắng hơi ánh hồng, mép ngoài cùng sáng nhất
        const rim = d > R - 1.6 ? 1 : 0.75;
        push(jx, jy, 255, 244, 250, rim, 0.72 + ord * 0.2 + rng.next() * 0.06);
      }
    }
  }

  // que cắm: 2 hàng hạt chạy từ mép dưới tấm ảnh xuống
  const stickLen = (o.stick ?? 0.6) * H;
  const bottom = H - pad + R * 0.4;
  for (let s = 0; s < stickLen; s += step * 0.8) {
    for (const dx of [-0.6, 0.6]) push(W / 2 + dx * step, bottom + s, 246, 236, 226, 0.45, 0.85 + (s / stickLen) * 0.15);
  }

  const n = rands.length;
  const start = new Float32Array(n * 3);
  const k = POS_SCALE / 32767; // giải nén toạ độ Int16 của bó hoa
  for (let i = 0; i < n; i++) {
    let j = 0;
    for (let tries = 0; tries < 16; tries++) {
      j = rng.int(cloud.count);
      if (cloud.mat[j] === MAT.petal) break;
    }
    start[i * 3] = cloud.position[j * 3] * k;
    start[i * 3 + 1] = cloud.position[j * 3 + 1] * k;
    start[i * 3 + 2] = cloud.position[j * 3 + 2] * k;
  }

  return {
    count: n,
    offset: new Float32Array(offs),
    start,
    color: new Uint8Array(cols),
    glow: new Float32Array(glow),
    order: new Float32Array(order),
    rand: new Float32Array(rands),
    spacing: step / H,
  };
}
