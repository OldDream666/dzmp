import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "youke1.picui.cn",
      },
    ],
  },
};

export default nextConfig;
