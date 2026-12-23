/**
 * BẢNG MÀU — đo từ ảnh mẫu (trung bình vùng 5–9 px quanh từng bông),
 * sau đó tách thành 3–4 tông: gốc cánh (tối), thân cánh, mép cánh (sáng), lõi.
 * Ghi chú bên phải là màu đo được trong ảnh.
 */
import { hex, type RGB } from './color';

export interface FlowerPalette {
  base: RGB; // gốc cánh / phần khuất
  body: RGB; // màu chủ đạo
  edge: RGB; // mép cánh bắt sáng
  heart: RGB; // lõi bông
}

/** Hồng phấn — đa số bông trong ảnh. Đo: thân #e89e9f, bóng #ca878c, lõi #c85a64, mép #e29da9 */
export const ROSE_PINK: FlowerPalette = {
  base: hex('#c47a86'),
  body: hex('#eaa0a4'),
  edge: hex('#f8cfcd'),
  heart: hex('#cc5f6d'),
};

/** Hồng nhạt ánh đào (bông trên-trái, nụ trên cùng). Đo: #dbb6a2 */
export const ROSE_BLUSH: FlowerPalette = {
  base: hex('#cf9f90'),
  body: hex('#ecc8b8'),
  edge: hex('#f9e7dd'),
  heart: hex('#dc9f93'),
};

/** Hồng kem trắng ánh hồng (bên trái). Đo: #d1b3a3 */
export const ROSE_CREAM: FlowerPalette = {
  base: hex('#c9b39d'),
  body: hex('#eee2d3'),
  edge: hex('#fdf8f0'),
  heart: hex('#dccbb0'),
};

/** Trắng ngà ánh xanh (dưới-trái). Đo: #d7d4a6 */
export const ROSE_IVORY: FlowerPalette = {
  base: hex('#b9b78a'),
  body: hex('#e8e6c6'),
  edge: hex('#fbfaee'),
  heart: hex('#cfd39c'),
};

/** Cát tường xanh kem (giữa-dưới). Đo: #c4c381 */
export const LISIANTHUS_GREEN: FlowerPalette = {
  base: hex('#a3a466'),
  body: hex('#d8d79e'),
  edge: hex('#f0efcc'),
  heart: hex('#b9bd72'),
};

/** Cẩm chướng hồng đào. Đo: #e2b9ae, #e7a99f; bóng #a97176 */
export const CARNATION_PEACH: FlowerPalette = {
  base: hex('#bf8582'),
  body: hex('#ebb8ac'),
  edge: hex('#fae2da'),
  heart: hex('#d99a92'),
};

export interface PomPalette {
  deep: RGB; // khe giữa các cánh nhỏ
  body: RGB;
  tip: RGB; // đầu cánh bắt sáng
}

/** Cúc pingpong hồng tím (bông lớn giữa). Đo: #e86db7, #eb69ba, #f063c2 */
export const POM_MAGENTA: PomPalette = {
  deep: hex('#9c2f78'),
  body: hex('#e766b6'),
  tip: hex('#f8a6d8'),
};

/** Cúc pingpong hồng tím nhạt (trên cùng). Đo: #e7a2bf */
export const POM_MAUVE: PomPalette = {
  deep: hex('#a76585'),
  body: hex('#e2a0c0'),
  tip: hex('#f6d0e2'),
};

export interface BudPalette {
  base: RGB;
  body: RGB;
  tip: RGB;
  stem: RGB;
}

/** Nụ cát tường xanh chanh. Đo: #bab06d, #98a359, #aeb33d */
export const BUD_LIME: BudPalette = {
  base: hex('#7f8e3a'),
  body: hex('#b8c157'),
  tip: hex('#dfe39a'),
  stem: hex('#6d7d3e'),
};

export interface SpikePalette {
  dark: RGB;
  light: RGB;
  stem: RGB;
}

/** Bông dài tím than (giữa, cạnh bông tím lớn). Đo: #40504d, #413749 */
export const SPIKE_INDIGO: SpikePalette = {
  dark: hex('#2f2f58'),
  light: hex('#56528a'),
  stem: hex('#3f5246'),
};

/** Bông dài tím xanh (mép phải). Đo: #6c617e, #8a8094 (bị lẫn nền) → tăng bão hoà */
export const SPIKE_VIOLET: SpikePalette = {
  dark: hex('#4f4596'),
  light: hex('#8b80d0'),
  stem: hex('#56684e'),
};

export interface LeafPalette {
  base: RGB;
  body: RGB;
  edge: RGB;
  rib: RGB;
}

/** Lá bạch đàn xanh xám. Đo (vùng ít lẫn nền): #5f7166 */
export const LEAF_EUCALYPTUS: LeafPalette = {
  base: hex('#3b4d43'),
  body: hex('#5c7366'),
  edge: hex('#859b8e'),
  rib: hex('#98ab9f'),
};

/** Lá xanh ô liu đậm lấp khe giữa các bông. Đo: #747054, #636c44 */
export const LEAF_OLIVE: LeafPalette = {
  base: hex('#323c22'),
  body: hex('#56623a'),
  edge: hex('#6f7b4b'),
  rib: hex('#86915d'),
};

/** Giấy gói trắng. Đo: #bcb6ab (vùng sáng), #b3b6b2 (bóng) — ảnh hơi tối nên albedo đặt sáng hơn. */
export const PAPER = {
  body: hex('#efede6'),
  edge: hex('#fbfaf6'),
  inner: hex('#d4d1c8'),
  print: hex('#3a3a3a'),
};

/** Ống giấy phía dưới (trắng lạnh hơn). Đo: #c9cdcc */
export const SLEEVE = { body: hex('#e2e5e4'), fold: hex('#c9cfd0') };

/** Lưới voan. Đo: #bcbcba */
export const TULLE = { net: hex('#ecebe7'), hem: hex('#fbfaf7') };

/** Ruy băng lụa hồng in chữ trắng. */
export const RIBBON = { body: hex('#e89ab0'), edge: hex('#c76d8c'), print: hex('#fbe7ee') };

/** Cuống / cành. */
export const STEM = { green: hex('#5d6b3e'), brown: hex('#5a5843') };
