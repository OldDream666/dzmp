import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // 源图统一为 WebP，这里让 next/image 再按浏览器能力输出 AVIF，进一步减小传输
    formats: ["image/avif", "image/webp"],
  },
};

export default nextConfig;
