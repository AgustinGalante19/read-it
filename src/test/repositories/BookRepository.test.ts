import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import bookRepository from '@/services/repositories/BookRepository';
import { removeBookThumbnail, uploadBookThumbnail } from '@/services/StorageService';
import { createTestDatabase } from '@/test/db/setupTestDb';
import { Book, BookStatus } from '@/types/Book';

let testDb: ReturnType<typeof createTestDatabase>;
const primaryKey = '48fdfcab-1bec-4306-a579-3ea70e3585f8.jpg';
const secondKey = '3ee94d41-ded6-4bc2-9b12-b2bb1525a96a.jpg';
const bookData: Book = {
  id: 0,
  google_id: 'g1',
  title: 'Book 1',
  authors: 'Author',
  publish_date: '2025',
  page_count: 100,
  inserted_at: '',
  start_date: null,
  finish_date: null,
  user_email: 'user@test.com',
  tags: 'Fiction',
  thumbnail_url: 'https://books.google.com/books/content?id=g1',
  id_book_status: BookStatus.WANT_TO_READ,
  book_type_id: 1,
};

vi.mock('@/services/database/kysely', () => {
  return {
    db: {
      __isTestDb: true,
      selectFrom: (...args: any[]) => (globalThis as any).__kysely.selectFrom(...args),
      insertInto: (...args: any[]) => (globalThis as any).__kysely.insertInto(...args),
      updateTable: (...args: any[]) => (globalThis as any).__kysely.updateTable(...args),
      deleteFrom: (...args: any[]) => (globalThis as any).__kysely.deleteFrom(...args),
      fn: (...args: any[]) => (globalThis as any).__kysely.fn(...args),
      transaction: (...args: any[]) => (globalThis as any).__kysely.transaction(...args),
    },
  };
});

vi.mock('@/services/StorageService', () => ({
  uploadBookThumbnail: vi.fn(),
  removeBookThumbnail: vi.fn(),
}));

describe('BookRepository (integration)', () => {
  beforeEach(async () => {
    vi.mocked(uploadBookThumbnail).mockReset().mockResolvedValue(primaryKey);
    vi.mocked(removeBookThumbnail).mockReset().mockResolvedValue(undefined);
    testDb = createTestDatabase();
    (globalThis as any).__kysely = testDb.db;

    await testDb.db
      .insertInto('readit_users')
      .values({ email: 'user@test.com', name: 'User' })
      .execute();

    await testDb.db
      .insertInto('readit_book_status')
      .values([
        { cd_status: 'WANT', ds_status: 'Want' },
        { cd_status: 'READING', ds_status: 'Reading' },
        { cd_status: 'READ', ds_status: 'Read' },
      ])
      .execute();

    await testDb.db
      .insertInto('readit_book_type')
      .values({ name: 'Default', code: 'default' })
      .execute();
  });

  afterEach(async () => {
    await testDb.db.destroy();
    testDb.sqlite.close();
  });

  it('creates and finds books by status', async () => {
    await bookRepository.createBook(bookData);

    await testDb.db
      .insertInto('readit_books')
      .values({
        google_id: 'g2',
        title: 'Book 2',
        user_email: 'user@test.com',
        id_book_status: BookStatus.READING,
        book_type_id: 1,
      })
      .execute();

    const want = await bookRepository.findBooksByStatus(
      'user@test.com',
      BookStatus.WANT_TO_READ,
    );
    const reading = await bookRepository.findBooksByStatus(
      'user@test.com',
      BookStatus.READING,
    );

    expect(want).toHaveLength(1);
    expect(reading).toHaveLength(1);
  });

  it('stores the uploaded key and deletes only the removed library entry’s upload', async () => {
    await testDb.db.insertInto('readit_users').values({ email: 'other@test.com' }).execute();
    await bookRepository.createBook(bookData);
    vi.mocked(uploadBookThumbnail).mockResolvedValueOnce(secondKey);
    await bookRepository.createBook({ ...bookData, user_email: 'other@test.com' });

    await bookRepository.deleteBook('g1', bookData.user_email);

    expect(uploadBookThumbnail).toHaveBeenCalledWith(bookData.thumbnail_url);
    expect(removeBookThumbnail).toHaveBeenCalledTimes(1);
    expect(removeBookThumbnail).toHaveBeenCalledWith(primaryKey);
    expect(await testDb.db.selectFrom('readit_books')
      .select(['user_email', 'thumbnail_key', 'thumbnail_url']).execute()).toEqual([
      { user_email: 'other@test.com', thumbnail_key: secondKey, thumbnail_url: null },
    ]);
  });

  it('cleans up the new upload when a duplicate library insert fails', async () => {
    await bookRepository.createBook(bookData);
    vi.mocked(uploadBookThumbnail).mockResolvedValueOnce(secondKey);

    await expect(bookRepository.createBook(bookData)).rejects.toThrow();

    expect(removeBookThumbnail).toHaveBeenCalledTimes(1);
    expect(removeBookThumbnail).toHaveBeenCalledWith(secondKey);
    expect(await testDb.db.selectFrom('readit_books').select('thumbnail_key').execute())
      .toEqual([{ thumbnail_key: primaryKey }]);
  });

  it('updates status and dates', async () => {
    await testDb.db
      .insertInto('readit_books')
      .values({
        google_id: 'g1',
        title: 'Book 1',
        user_email: 'user@test.com',
        id_book_status: BookStatus.WANT_TO_READ,
        book_type_id: 1,
      })
      .execute();

    await bookRepository.updateBookStatus(
      'g1',
      'user@test.com',
      BookStatus.READING,
      { startDate: '2024-01-01 12:00:00' },
    );

    const book = await bookRepository.findBookByGoogleId(
      'g1',
      'user@test.com',
    );
    expect(book?.start_date).toBe('2024-01-01 12:00:00');
  });

  it('records last reading info', async () => {
    await testDb.db
      .insertInto('readit_user_devices')
      .values({
        id: 1,
        user_email: 'user@test.com',
        device_code: 'dev',
        device_name: 'Kindle',
      })
      .execute();

    await testDb.db
      .insertInto('readit_books')
      .values({
        google_id: 'g1',
        title: 'Book 1',
        user_email: 'user@test.com',
        id_book_status: BookStatus.READING,
        book_hash: 'hash',
        book_type_id: 1,
      })
      .execute();

    await bookRepository.recordLastReadingInfo({
      totalReadPages: 10,
      totalReadTime: 100,
      lastOpen: '123',
      hash: 'hash',
      deviceCode: 'dev',
    });

    const book = await bookRepository.findBookByGoogleId(
      'g1',
      'user@test.com',
    );
    expect(book?.book_total_read_pages).toBe(10);
    expect(book?.book_total_read_time).toBe(100);
    expect(book?.book_last_open).toBe('123');
  });
});
