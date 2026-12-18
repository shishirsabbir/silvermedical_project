import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@silver-medical/ui'],
  devIndicators: false,
  allowedDevOrigins: ['localhost','127.0.0.1'],
};

export default nextConfig;
