import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/koreader/books/[deviceCode]/route';
import { createTestDatabase } from '@/test/db/setupTestDb';
import { BookStatus } from '@/types/Book';

let testDb: ReturnType<typeof createTestDatabase>;

vi.mock('@/services/database/kysely', () => ({
  get db() {
    return testDb.db;
  },
}));

function getBooks(deviceCode: string, query = '') {
  const request = new NextRequest(
    `http://localhost/api/koreader/books/${deviceCode}${query}`,
  );
  return GET(request, { params: Promise.resolve({ deviceCode }) });
}

describe('GET /api/koreader/books/[deviceCode]', () => {
  beforeEach(() => {
    testDb = createTestDatabase();
    testDb.sqlite.exec(`
      INSERT INTO readit_book_status (id, cd_status, ds_status) VALUES
        (${BookStatus.WANT_TO_READ}, 'WANT_TO_READ', 'Want to read'),
        (${BookStatus.READING}, 'READING', 'Reading'),
        (${BookStatus.READ}, 'READ', 'Read'),
        (${BookStatus.NOT_FINISH}, 'NOT_FINISH', 'Not finished');
      INSERT INTO readit_users (email) VALUES ('reader@test.com'), ('empty@test.com'), ('other@test.com');
      INSERT INTO readit_user_devices (device_code, user_email) VALUES
        ('reader', 'reader@test.com'), ('empty', 'empty@test.com'), ('other', 'other@test.com');
      INSERT INTO readit_books (google_id, title, authors, user_email, id_book_status) VALUES
        ('want', 'Want to read', 'Author', 'reader@test.com', ${BookStatus.WANT_TO_READ}),
        ('reading', 'Reading', 'Author', 'reader@test.com', ${BookStatus.READING}),
        ('read', 'Read', 'Author', 'reader@test.com', ${BookStatus.READ}),
        ('unfinished', 'Unfinished', 'Author', 'reader@test.com', ${BookStatus.NOT_FINISH}),
        ('unclassified', 'Unclassified', 'Author', 'reader@test.com', NULL),
        ('other', 'Another user’s book', 'Author', 'other@test.com', ${BookStatus.READING});
    `);
  });

  afterEach(async () => {
    await testDb.db.destroy();
    testDb.sqlite.close();
  });

  it.each(['', '?books=DEFAULT', '?books=unknown'])(
    'returns only reading and want-to-read books with query %j',
    async (query) => {
      const response = await getBooks('reader', query);

      expect(response.status).toBe(200);
      const books = await response.json();
      expect(books).toHaveLength(2);
      expect(books).toEqual(
        expect.arrayContaining([
          { id: 1, googleId: 'want', bookInfo: 'Want to read - Author' },
          { id: 2, googleId: 'reading', bookInfo: 'Reading - Author' },
        ]),
      );
    },
  );

  it('returns every book in the device owner’s library with books=ALL', async () => {
    const response = await getBooks('reader', '?books=ALL');

    expect(response.status).toBe(200);
    const books = await response.json();
    expect(books.map((book: { googleId: string }) => book.googleId).sort()).toEqual([
      'read', 'reading', 'unclassified', 'unfinished', 'want',
    ]);
  });

  it('returns an empty list when the device owner has no books', async () => {
    const response = await getBooks('empty', '?books=ALL');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
  });

  it('returns 401 for an invalid device even with books=ALL', async () => {
    const response = await getBooks('invalid', '?books=ALL');

    expect(response.status).toBe(401);
  });
});
