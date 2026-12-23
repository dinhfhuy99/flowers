'use client';

import dynamic from 'next/dynamic';

// three.js chỉ chạy trên trình duyệt (WebGL) → tắt render phía server cho phần này.
const BouquetViewer = dynamic(() => import('./BouquetViewer'), {
  ssr: false,
  loading: () => <div style={{ position: 'fixed', inset: 0, background: '#06050a' }} />,
});

export default function ClientViewer() {
  return <BouquetViewer />;
}
