import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // deploy.sh compila en .next-build y recién después reemplaza, para no cortar el sitio
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;
