import { use, useState } from 'react';
import invariant from 'tiny-invariant';
import { OutboxContext } from './outbox-context.ts';
import type { Outbox } from './use-outbox.ts';

export function useSharedOutbox(): Outbox {
  const outbox = use(OutboxContext);

  invariant(outbox, 'an OutboxProvider wraps every page');

  const [previous] = useState(
    () => new WeakSet(outbox.entries.filter((entry) => entry.state === 'sent')),
  );

  const [initialMessageID] = useState(outbox.sentMessageID);

  return {
    ...outbox,
    entries: outbox.entries.filter((entry) => !previous.has(entry)),
    sentMessageID: outbox.sentMessageID === initialMessageID ? null : outbox.sentMessageID,
  };
}
