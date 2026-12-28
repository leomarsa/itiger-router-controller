import { useState } from 'react';
import { PAGE_SIZES } from '../utils/pages';

const stored = (key: string): number => {
  const n = Number(localStorage.getItem(key));
  return PAGE_SIZES.includes(n) ? n : PAGE_SIZES[0]!;
};

/** The page and its size. Another `list` (other filters, say) starts at the first page; the size is kept in this browser. */
export function usePaging(list: string, key = 'itiger-page-size') {
  const [at, setAt] = useState({ list, page: 1 });
  if (at.list !== list) setAt({ list, page: 1 });
  const [size, setSize] = useState(() => stored(key));
  return {
    page: at.list === list ? at.page : 1, size,
    onPage: (page: number) => setAt({ list, page }),
    onSize: (n: number) => { localStorage.setItem(key, String(n)); setSize(n); setAt({ list, page: 1 }); },
  };
}
