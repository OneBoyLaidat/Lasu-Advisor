import type { NextConfig } from 'next';
const nextConfig: NextConfig = {
  ...(process.env.NEXT_OUTPUT_STANDALONE === '1' ? { output: 'standalone' as const } : {}),
  allowedDevOrigins: ['**.run.app', '**.googleusercontent.com', '**.google.com', '127.0.0.1'],
  reactStrictMode: true,
  poweredByHeader: false,
  experimental: { optimizePackageImports: ['@supabase/supabase-js'] },
};
export default nextConfig;
