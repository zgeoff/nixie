import { use, useEffect } from 'react';
import type { OperationName } from '../types.ts';
import { CatchUpContext } from './catch-up-context.ts';

// Whether what the page read through the operation may still be old, so a button that acts on it stays
// off.
export function useCatchingUp(operation: OperationName): boolean {
  const catchUp = use(CatchUpContext);
  const addWait = catchUp.addWait;

  useEffect(() => addWait(operation), [addWait, operation]);

  return catchUp.late === 'all' || catchUp.late.includes(operation);
}
