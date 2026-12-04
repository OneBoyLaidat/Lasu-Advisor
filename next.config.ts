import type { NextConfig } from 'next';
const nextConfig: NextConfig = {
  output: 'standalone',
  allowedDevOrigins: ['**.run.app', '**.googleusercontent.com', '**.google.com', '127.0.0.1'],
  reactStrictMode: true,
  poweredByHeader: false,
  experimental: { optimizePackageImports: ['@supabase/supabase-js'] },
};
export default nextConfig;
