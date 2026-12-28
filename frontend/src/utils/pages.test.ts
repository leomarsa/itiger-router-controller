import { describe, expect, it } from 'vitest';
import { pageOf } from './pages';

describe('pages', () => {
  const rows = Array.from({ length: 45 }, (_, i) => i + 1);
  it('cuts the list, and stays inside it when it gets shorter', () => {
    expect(pageOf(rows, 1, 20)).toMatchObject({ page: 1, pages: 3, from: 1, to: 20 });
    expect(pageOf(rows, 3, 20)).toMatchObject({ rows: [41, 42, 43, 44, 45], from: 41, to: 45 });
    expect(pageOf(rows.slice(0, 21), 3, 20)).toMatchObject({ page: 2, pages: 2, rows: [21] });
    expect(pageOf([], 1, 20)).toEqual({ rows: [], page: 1, pages: 1, from: 0, to: 0 });
  });
});
