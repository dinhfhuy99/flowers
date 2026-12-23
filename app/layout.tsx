import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '❤️❤️',
  description: 'Bó hoa 3D dựng hoàn toàn bằng các hạt sáng (point cloud) với Next.js + three.js.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#06050a',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // suppressHydrationWarning: một số tiện ích trình duyệt (vd. Bitdefender, Grammarly) tự chèn thuộc tính
  // vào <html>/<body> trước khi React chạy → React báo "hydration mismatch" dù code không sai.
  // Chỉ bỏ qua khác biệt thuộc tính của chính 2 thẻ này, không ảnh hưởng phần còn lại.
  return (
    <html lang="vi" suppressHydrationWarning>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
