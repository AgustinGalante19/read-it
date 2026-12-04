import { get } from 'node:https';
import { Readable } from 'node:stream';
import { getThumbnailBaseUrl, getThumbnailLanIp } from '@/services/storage/thumbnail-urls';

const coverFilename = /^[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp|gif|avif)$/;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ filename: string }> },
): Promise<Response> {
  const ip = getThumbnailLanIp();
  if (!ip) return new Response(null, { status: 404 });

  const base = getThumbnailBaseUrl();
  const { filename } = await params;
  if (!base || !coverFilename.test(filename)) {
    return new Response(null, { status: 404 });
  }

  const url = new URL(filename, base);
  return new Promise<Response>((resolve, reject) => {
    const upstream = get(url, {
      hostname: ip,
      servername: url.hostname,
      headers: { Host: url.host },
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),
    }, (response) => {
      const contentType = response.headers['content-type'];
      if (response.statusCode !== 200 || !contentType?.startsWith('image/')) {
        response.resume();
        resolve(new Response(null, { status: response.statusCode === 404 ? 404 : 502 }));
        return;
      }

      resolve(new Response(Readable.toWeb(response) as ReadableStream<Uint8Array>, {
        headers: { 'Content-Type': contentType, 'X-Content-Type-Options': 'nosniff' },
      }));
    });
    upstream.on('error', reject);
  }).catch(() => new Response(null, { status: 502 }));
}
