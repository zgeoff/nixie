import type { ReactNode } from 'react';
import { OutboxContext } from './outbox-context.ts';
import { useOutbox } from './use-outbox.ts';

export interface OutboxProviderProps {
  readonly children: ReactNode;
}

// Holds the messages this device wrote for the conversation before it was a thread.
export function OutboxProvider(props: OutboxProviderProps): ReactNode {
  const outbox = useOutbox();

  return <OutboxContext value={outbox}>{props.children}</OutboxContext>;
}
