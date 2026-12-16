import { use } from 'react';
import invariant from 'tiny-invariant';
import { OutboxContext } from './outbox-context.ts';
import type { Outbox } from './use-outbox.ts';

export function useSharedOutbox(): Outbox {
  const outbox = use(OutboxContext);

  invariant(outbox, 'an OutboxProvider wraps every page');

  return outbox;
}
