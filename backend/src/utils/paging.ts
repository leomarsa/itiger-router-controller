/** Rows per page a list offers, the first one when none is asked for. The screens offer the same (frontend/src/utils/pages.ts). */
export const PAGE_SIZES = [20, 50, 100];

/** The page asked for in `body`, or the last one there is when the list has shrunk since. */
export function pageAt(body: { page?: unknown; size?: unknown }, total: number): { page: number; limit: number; offset: number } {
  const limit = PAGE_SIZES.includes(body.size as number) ? (body.size as number) : PAGE_SIZES[0]!;
  const last = Math.max(1, Math.ceil(total / limit));
  const page = Number.isInteger(body.page) ? Math.min(Math.max(1, body.page as number), last) : 1;
  return { page, limit, offset: (page - 1) * limit };
}
