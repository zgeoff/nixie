import type { ReactNode } from 'react';
import { OutboxContext } from './outbox-context.ts';
import { useOutbox } from './use-outbox.ts';

export interface OutboxProviderProps {
  readonly children: ReactNode;
}

// Holds the composer's draft above the router, so a move to another page keeps it. It lives in
// memory for the signed-in session and goes on sign-out.
export function OutboxProvider(props: OutboxProviderProps): ReactNode {
  const outbox = useOutbox();

  return <OutboxContext value={outbox}>{props.children}</OutboxContext>;
}
