/**
 * Màu sRGB 0..1. Bảng màu được đo trực tiếp từ ảnh mẫu (lấy trung bình vùng
 * nhỏ quanh từng bông), rồi chỉnh nhẹ để bù ánh sáng trong ảnh.
 * Shader sẽ đổi sang không gian tuyến tính trước khi tính chiếu sáng.
 */
export type RGB = [number, number, number];

export function hex(h: string): RGB {
  const n = parseInt(h.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function mixRGB(a: RGB, b: RGB, t: number, out: RGB = [0, 0, 0]): RGB {
  out[0] = a[0] + (b[0] - a[0]) * t;
  out[1] = a[1] + (b[1] - a[1]) * t;
  out[2] = a[2] + (b[2] - a[2]) * t;
  return out;
}

export function scaleRGB(a: RGB, s: number, out: RGB = [0, 0, 0]): RGB {
  out[0] = a[0] * s;
  out[1] = a[1] * s;
  out[2] = a[2] * s;
  return out;
}

export function copyRGB(a: RGB, out: RGB): RGB {
  out[0] = a[0];
  out[1] = a[1];
  out[2] = a[2];
  return out;
}
