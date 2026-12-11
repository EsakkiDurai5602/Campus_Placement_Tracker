import { useState } from 'react';

export function useCursorPagination() {
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const [page, setPage] = useState(1);
  const pageIndex = page - 1;

  return {
    cursor: cursors[pageIndex],
    page,
    hasPrevious: page > 1,
    previous() {
      setPage((current) => Math.max(1, current - 1));
    },
    next(nextCursor: string | undefined) {
      if (!nextCursor) return;
      setCursors((current) => [...current.slice(0, pageIndex + 1), nextCursor]);
      setPage((current) => current + 1);
    },
    reset() {
      setCursors([undefined]);
      setPage(1);
    }
  };
}
