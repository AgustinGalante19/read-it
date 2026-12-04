import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { removeBookThumbnail, uploadBookThumbnail } from '@/services/StorageService';
import { resolveThumbnailUrl } from '@/services/storage/thumbnail-urls';

const hostedBase = 'https://covers.example.test/thumbnails/';
const source = 'http://books.google.com/books/content?id=book';
const fetchMock = vi.fn<typeof fetch>();

describe('self-hosted thumbnails', () => {
  beforeEach(() => {
    vi.stubEnv('THUMBNAIL_BASE_URL', hostedBase);
    vi.stubEnv('THUMBNAIL_WRITE_PASSWORD', 'test-password');
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('uploads a cover with server credentials and returns only its storage key', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(new Uint8Array([255, 216, 255]), {
        headers: { 'Content-Type': 'image/jpeg' },
      }))
      .mockResolvedValueOnce(new Response(null, { status: 201 }));

    const key = await uploadBookThumbnail(source);
    expect(key).toMatch(/^[a-f0-9-]{36}\.jpg$/);
    const [upload, options] = fetchMock.mock.calls[1];
    expect(String(upload)).toBe(hostedBase + key);
    expect(options).toMatchObject({
      method: 'PUT',
      redirect: 'error',
      headers: {
        Authorization: 'Basic ' + Buffer.from('readit:test-password').toString('base64'),
        'Content-Type': 'image/jpeg',
      },
    });
  });

  it('follows Open Library redirects to an archive image before uploading it', async () => {
    const firstRedirect = 'https://archive.org/download/cover.jpg';
    const archiveImage = 'https://ia800703.us.archive.org/cover.jpg';
    fetchMock
      .mockResolvedValueOnce(Response.redirect(firstRedirect))
      .mockResolvedValueOnce(Response.redirect(archiveImage))
      .mockResolvedValueOnce(new Response(new Uint8Array([255, 216, 255]), {
        headers: { 'Content-Type': 'image/jpeg' },
      }))
      .mockResolvedValueOnce(new Response(null, { status: 201 }));

    const key = await uploadBookThumbnail('https://covers.openlibrary.org/b/id/123-M.jpg');
    expect(fetchMock.mock.calls.map(([url]) => String(url)).slice(1)).toEqual([
      firstRedirect,
      archiveImage,
      hostedBase + key,
    ]);
  });

  it('rejects a redirect to a different host before making another request', async () => {
    fetchMock.mockResolvedValueOnce(Response.redirect('https://unrelated.example/cover.jpg'));

    await expect(uploadBookThumbnail(source)).rejects.toThrow('Unsupported thumbnail source');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('requires the hosted service for uploads', async () => {
    vi.stubEnv('THUMBNAIL_BASE_URL', '');

    await expect(uploadBookThumbnail(source)).rejects.toThrow('THUMBNAIL_BASE_URL is required');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('only deletes new uploads and treats an already missing upload as deleted', async () => {
    fetchMock.mockImplementation(async () => new Response(null, { status: 404 }));
    await removeBookThumbnail('book.jpg');
    await removeBookThumbnail('books/book.jpg');
    await removeBookThumbnail(null);
    expect(fetchMock).not.toHaveBeenCalled();

    const key = '3ee94d41-ded6-4bc2-9b12-b2bb1525a96a.jpg';
    await removeBookThumbnail('books/' + key);
    expect(fetchMock).not.toHaveBeenCalled();

    await removeBookThumbnail(key);
    await removeBookThumbnail('books/uploads/' + key);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toBe(hostedBase + key);
    expect(fetchMock.mock.calls[0][1]?.method).toBe('DELETE');
    expect(String(fetchMock.mock.calls[1][0])).toBe(hostedBase + 'books/uploads/' + key);
    expect(fetchMock.mock.calls[1][1]?.method).toBe('DELETE');
  });

  it('resolves both imported paths and preserves external fallbacks', () => {
    expect(resolveThumbnailUrl('book.jpg', source)).toBe(hostedBase + 'book.jpg');
    expect(resolveThumbnailUrl('books/book.jpg', source)).toBe(hostedBase + 'book.jpg');
    expect(resolveThumbnailUrl('books/uploads/book.jpg', source)).toBe(hostedBase + 'book.jpg');
    expect(resolveThumbnailUrl(null, source)).toBe(source);
    expect(resolveThumbnailUrl('../book.jpg', source)).toBe(source);
    vi.stubEnv('THUMBNAIL_BASE_URL', '');
    expect(resolveThumbnailUrl('book.jpg', source)).toBe(source);
    expect(resolveThumbnailUrl('book.jpg', 'https://read-it.site/book.jpg')).toBeNull();
  });

  it('uses the local reader in development when a LAN address is set', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('THUMBNAIL_LAN_IP', '192.168.0.112');
    expect(resolveThumbnailUrl('books/book.jpg', source)).toBe('/api/dev-thumbnails/book.jpg');
    expect(resolveThumbnailUrl('book.jpg', null, 'http://localhost:3000'))
      .toBe('http://localhost:3000/api/dev-thumbnails/book.jpg');
    expect(resolveThumbnailUrl(null, source)).toBe(source);

    vi.stubEnv('NODE_ENV', 'production');
    expect(resolveThumbnailUrl('book.jpg', source)).toBe(hostedBase + 'book.jpg');
  });
});
