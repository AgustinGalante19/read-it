import { BookStatus } from "@/types/Book"
import { NextRequest } from "next/server"
import { validateDeviceCode } from "@/lib/validateDevice"
import { db } from "@/services/database/kysely"
import { resolveThumbnailUrl } from "@/services/storage/thumbnail-urls"

export async function GET(
  req: NextRequest,
  ctx: RouteContext<"/api/koreader/books/[deviceCode]">,
) {
  const { deviceCode } = await ctx.params

  const validation = await validateDeviceCode(deviceCode)
  if (!validation.valid) {
    return Response.json({ error: validation.error }, { status: 401 })
  }

  const includeAllBooks = req.nextUrl.searchParams.get("books") === "ALL"
  const result = await db
    .selectFrom("readit_books as rb")
    .innerJoin("readit_user_devices as rud", "rb.user_email", "rud.user_email")
    .select(({ fn, val }) => [
      "rb.id",
      "rb.thumbnail_key as thumbnailKey",
      "rb.thumbnail_url as thumbnailFallback",
      "rb.google_id as googleId",
      fn<string>("concat", ["rb.title", val(" - "), "rb.authors"]).as(
        "bookInfo",
      ),
    ])
    .where("rud.device_code", "=", deviceCode)
    .$if(!includeAllBooks, (query) =>
      query.where("rb.id_book_status", "in", [
        BookStatus.READING,
        BookStatus.WANT_TO_READ,
      ]),
    )
    .execute()

  return Response.json(result.map(({ thumbnailKey, thumbnailFallback, ...book }) => ({
    ...book,
    thumbnailUrl: resolveThumbnailUrl(thumbnailKey, thumbnailFallback, req.nextUrl.origin),
  })))
}
