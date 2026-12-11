import { Button } from './primitives';

interface CursorPaginationProps {
  page: number;
  hasPrevious: boolean;
  hasNext: boolean;
  isLoading?: boolean;
  onPrevious: () => void;
  onNext: () => void;
}

export function CursorPagination({
  page,
  hasPrevious,
  hasNext,
  isLoading = false,
  onPrevious,
  onNext
}: CursorPaginationProps) {
  if (!hasPrevious && !hasNext) return null;

  return (
    <nav aria-label="Pagination" className="flex items-center justify-end gap-2">
      <Button variant="secondary" disabled={!hasPrevious || isLoading} onClick={onPrevious}>
        Previous
      </Button>
      <span className="text-xs font-medium text-slate-500">Page {page}</span>
      <Button disabled={!hasNext || isLoading} onClick={onNext}>
        Next
      </Button>
    </nav>
  );
}
