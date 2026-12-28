/** Rows per page a list offers; the server knows the same ones (backend/src/utils/paging.ts). */
export const PAGE_SIZES = [20, 50, 100];

export interface PageView { page: number; pages: number; from: number; to: number }

/** Where a page stands in a list of `total`; past the end, the last one. */
export function viewOf(total: number, page: number, size: number): PageView {
  const pages = Math.max(1, Math.ceil(total / size));
  const at = Math.min(Math.max(1, page), pages);
  const start = (at - 1) * size;
  return { page: at, pages, from: total ? start + 1 : 0, to: Math.min(start + size, total) };
}

/** A page cut from a list that is all here. */
export function pageOf<T>(rows: T[], page: number, size: number): PageView & { rows: T[] } {
  const view = viewOf(rows.length, page, size);
  return { ...view, rows: rows.slice((view.page - 1) * size, view.to) };
}
