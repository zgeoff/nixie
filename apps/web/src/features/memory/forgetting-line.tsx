import type { ReactNode } from 'react';
import { formatForgetCounts } from './format-forget-counts.ts';
import type { ForgetProgress } from './run-forget-all.ts';

// What a forget of several items says while it goes on. The page sends each one, so leaving it stops
// the forget.
export function ForgettingLine(props: ForgetProgress): ReactNode {
  return (
    <span role="status">
      {formatForgetCounts(props, 'upper')} Keep this page open. The forget stops when you leave it.
    </span>
  );
}
