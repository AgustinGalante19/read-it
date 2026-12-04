import type { NextConfig } from 'next';
import { getThumbnailBaseUrl } from './src/services/storage/thumbnail-urls';

const thumbnailBase = getThumbnailBaseUrl();

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      { hostname: 'books.google.com' },
      { protocol: 'https', hostname: 'books.googleusercontent.com' },
      { protocol: 'https', hostname: 'covers.openlibrary.org', pathname: '/b/**' },
      ...(thumbnailBase ? [new URL('**', thumbnailBase)] : []),
    ],
  },
  experimental: {
    mcpServer: true,
  },
};

export default nextConfig;
