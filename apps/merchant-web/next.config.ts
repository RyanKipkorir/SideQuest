import type { NextConfig } from 'next';
import { fileURLToPath } from 'node:url';

const nextConfig: NextConfig = {
  // Monorepo: trace files from the repo root so standalone output includes workspace packages.
  outputFileTracingRoot: fileURLToPath(new URL('../..', import.meta.url)),
  images: {
    remotePatterns: [{ protocol: 'https', hostname: 'images.unsplash.com' }],
  },
};

export default nextConfig;
