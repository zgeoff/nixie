import { use } from 'react';
import { CatchUpContext } from './catch-up-context.ts';

// Whether the page may still show an old state, so a button that acts on what it shows stays off.
export function useCatchingUp(): boolean {
  return use(CatchUpContext);
}
