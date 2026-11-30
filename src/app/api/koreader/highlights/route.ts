import { validateDeviceCode } from "@/lib/validateDevice"
import { addBookHighlight } from "@/services/BookHighlightService"

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json(
      { success: false, error: "Invalid JSON body" },
      { status: 400 },
    )
  }

  const { book_hash, googleId, created_at, device_code, highlight_text, page, isNote = false } = body

  const validation = await validateDeviceCode(device_code)
  if (!validation.valid) {
    return Response.json(
      { success: false, error: validation.error || "Invalid device code" },
      { status: 400 },
    )
  }

  if (typeof isNote !== "boolean") {
    return Response.json(
      { success: false, error: "isNote must be a boolean" },
      { status: 400 },
    )
  }

  const createdAt =
    typeof created_at === "string" ? new Date(created_at) : new Date(NaN)
  if (Number.isNaN(createdAt.getTime())) {
    return Response.json(
      { success: false, error: "Invalid created_at date" },
      { status: 400 },
    )
  }

  const result = await addBookHighlight({
    book_hash,
    googleId,
    created_at: createdAt,
    device_code,
    highlight_text,
    id: 0,
    page,
    isNote,
  })

  const { status, ...response } = result
  return Response.json(response, { status: result.success ? 200 : status ?? 500 })
}
