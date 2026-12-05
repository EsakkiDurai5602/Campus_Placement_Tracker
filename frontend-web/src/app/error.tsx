'use client';

import { Button, ErrorBanner } from '@/components/ui/primitives';

export default function GlobalError({
  error,
  reset
}: {
  error: Error;
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-lg space-y-4 py-12">
      <ErrorBanner message={error.message || 'Something went wrong while loading this page.'} />
      <Button onClick={reset}>Try again</Button>
    </div>
  );
}
