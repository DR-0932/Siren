import { env } from "node:process";

const api = env.API_ORIGIN ?? "http://127.0.0.1:3002";

/** @type {import('next').NextConfig} */
const nextConfig = {
  devIndicators: false,
  experimental: { proxyClientMaxBodySize: "25mb" },
  // Keep session cookies and uploads on the public website origin.
  async rewrites() {
    return ["api", "jobs", "reminders"].map((prefix) => ({
      source: `/${prefix}/:path*`,
      destination: `${api}/${prefix}/:path*`,
    }));
  },
};

export default nextConfig;
