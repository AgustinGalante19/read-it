import { isIPv4 } from 'node:net';

export function getThumbnailBaseUrl(): URL | null {
  const value = process.env.THUMBNAIL_BASE_URL?.trim();
  if (!value) return null;

  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('THUMBNAIL_BASE_URL must be an HTTPS directory URL');
  }
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url;
}

export function getThumbnailLanIp(): string | null {
  if (process.env.NODE_ENV !== 'development') return null;

  const ip = process.env.THUMBNAIL_LAN_IP?.trim();
  return ip && isIPv4(ip) ? ip : null;
}

const thumbnailKeyPattern = /^(?:books\/(?:uploads\/)?)?[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp|gif|avif)$/;
const retiredThumbnailUrl = /^https?:\/\/read-it\.site\//i;

export function resolveThumbnailUrl(
  key: string | null | undefined,
  fallback: string | null | undefined,
  requestOrigin?: string,
): string | null {
  const base = key && thumbnailKeyPattern.test(key) ? getThumbnailBaseUrl() : null;
  if (base && key) {
    const filename = key.slice(key.lastIndexOf('/') + 1);
    if (getThumbnailLanIp()) {
      const path = `/api/dev-thumbnails/${filename}`;
      return requestOrigin ? new URL(path, requestOrigin).href : path;
    }
    return new URL(filename, base).href;
  }

  return fallback && !retiredThumbnailUrl.test(fallback) ? fallback : null;
}
