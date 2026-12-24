/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(process.env.RECALLDESK_E2E === '1' ? {
    distDir: '.next-e2e',
    experimental: { cpus: 2 },
    webpack(config) {
      config.cache = false;
      return config;
    },
  } : {}),
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
}

export default nextConfig
