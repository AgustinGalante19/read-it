import { randomUUID } from 'node:crypto';
import { getThumbnailBaseUrl } from './storage/thumbnail-urls';

const MAX_THUMBNAIL_BYTES = 5 * 1024 * 1024;
const MAX_COVER_REDIRECTS = 3;
const openLibraryCoverHost = 'covers.openlibrary.org';
const googleCoverHosts = new Set(['books.google.com', 'books.googleusercontent.com']);
const redirectStatuses = new Set([301, 302, 303, 307, 308]);
const imageExtensions = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
  ['image/avif', 'avif'],
]);
const ownedThumbnailKey = /^(?:books\/uploads\/)?[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.(?:jpg|png|webp|gif|avif)$/;

function requireThumbnailBaseUrl(): URL {
  const base = getThumbnailBaseUrl();
  if (!base) throw new Error('THUMBNAIL_BASE_URL is required');
  return base;
}

async function writeHostedThumbnail(
  base: URL,
  key: string,
  method: 'PUT' | 'DELETE',
  image?: { body: ArrayBuffer; contentType: string },
): Promise<void> {
  const password = process.env.THUMBNAIL_WRITE_PASSWORD;
  if (!password) throw new Error('THUMBNAIL_WRITE_PASSWORD is required');

  const response = await fetch(new URL(key, base), {
    method,
    headers: {
      Authorization: `Basic ${Buffer.from(`readit:${password}`).toString('base64')}`,
      ...(image ? { 'Content-Type': image.contentType } : {}),
    },
    body: image?.body,
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok && !(method === 'DELETE' && response.status === 404)) {
    throw new Error(`Thumbnail ${method} failed with status ${response.status}`);
  }
}

async function downloadThumbnail(imageUrl: string): Promise<Response> {
  let source = new URL(imageUrl);
  const fromOpenLibrary = source.hostname === openLibraryCoverHost;
  if (source.protocol === 'http:') source.protocol = 'https:';

  const signal = AbortSignal.timeout(10000);
  for (let redirects = 0; redirects <= MAX_COVER_REDIRECTS; redirects++) {
    const { hostname, protocol, username, password, port } = source;
    const allowedHost = fromOpenLibrary
      ? hostname === openLibraryCoverHost || (redirects > 0 && (
        hostname === 'archive.org' || /^ia\d+\.us\.archive\.org$/.test(hostname)
      ))
      : googleCoverHosts.has(hostname);
    if (!allowedHost || protocol !== 'https:' || username || password || port) {
      throw new Error('Unsupported thumbnail source');
    }

    const response = await fetch(source, { redirect: 'manual', signal });
    if (!redirectStatuses.has(response.status)) return response;

    const location = response.headers.get('location');
    await response.body?.cancel();
    if (!location) throw new Error('Thumbnail redirect is missing its location');
    source = new URL(location, source);
  }

  throw new Error('Too many thumbnail redirects');
}

export async function uploadBookThumbnail(imageUrl: string): Promise<string> {
  const base = requireThumbnailBaseUrl();
  const response = await downloadThumbnail(imageUrl);

  if (!response.ok) {
    throw new Error(
      `Could not download thumbnail (${response.status} ${response.statusText})`,
    );
  }

  const contentType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? '';
  const extension = imageExtensions.get(contentType);
  if (!extension) throw new Error('Unsupported thumbnail content type');
  if (Number(response.headers.get('content-length')) > MAX_THUMBNAIL_BYTES) {
    throw new Error('Thumbnail is too large');
  }

  const body = await response.arrayBuffer();
  if (!body.byteLength || body.byteLength > MAX_THUMBNAIL_BYTES) {
    throw new Error('Invalid thumbnail size');
  }

  const key = `${randomUUID()}.${extension}`;
  await writeHostedThumbnail(base, key, 'PUT', { body, contentType });
  return key;
}

export async function removeBookThumbnail(key: string | null): Promise<void> {
  // Imported covers can be shared across accounts. Only generated uploads are owned by one row.
  if (!key || !ownedThumbnailKey.test(key)) return;
  await writeHostedThumbnail(requireThumbnailBaseUrl(), key, 'DELETE');
}
