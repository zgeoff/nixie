import type { ReactNode } from 'react';
import { OutboxContext } from './outbox-context.ts';
import { useOutbox } from './use-outbox.ts';

export interface OutboxProviderProps {
  readonly children: ReactNode;

  // runs when nixie refuses the session on a send
  readonly onSignedOut: () => void;
}

// Holds the outbox and the composer's draft above the router, so a move to another page keeps
// both and the retries go on. They live in memory for the signed-in session and go on sign-out.
export function OutboxProvider(props: OutboxProviderProps): ReactNode {
  const outbox = useOutbox(props.onSignedOut);

  return <OutboxContext value={outbox}>{props.children}</OutboxContext>;
}
