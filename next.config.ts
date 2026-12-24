import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // xuất trang tĩnh vào thư mục out/ (Cloudflare chỉ việc phục vụ file; Vercel vẫn chạy bình thường)
  output: "export",
};

export default nextConfig;
