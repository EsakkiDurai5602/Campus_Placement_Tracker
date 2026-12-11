import React from 'react';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CursorPagination } from '@/components/ui/CursorPagination';
import { useCursorPagination } from '@/hooks/useCursorPagination';

describe('cursor pagination', () => {
  it('keeps next-page navigation visible when the current filtered page is empty', () => {
    const onNext = vi.fn();
    const onPrevious = vi.fn();

    render(
      <CursorPagination
        page={2}
        hasPrevious={true}
        hasNext={true}
        onPrevious={onPrevious}
        onNext={onNext}
      />
    );

    expect(screen.getByText('Page 2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(onNext).toHaveBeenCalledOnce();
    expect(onPrevious).toHaveBeenCalledOnce();
  });

  it('tracks previous cursors and resets to the first page', () => {
    const { result } = renderHook(() => useCursorPagination());

    act(() => result.current.next('cursor-2'));
    expect(result.current.cursor).toBe('cursor-2');
    expect(result.current.page).toBe(2);
    expect(result.current.hasPrevious).toBe(true);

    act(() => result.current.previous());
    expect(result.current.cursor).toBeUndefined();
    expect(result.current.page).toBe(1);

    act(() => result.current.reset());
    expect(result.current.cursor).toBeUndefined();
    expect(result.current.page).toBe(1);
    expect(result.current.hasPrevious).toBe(false);
  });
});
