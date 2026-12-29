import { use, useSyncExternalStore } from 'react';
import invariant from 'tiny-invariant';
import type { UnsentEntry, UnsentSender } from './types.ts';
import { UnsentContext } from './unsent-context.ts';

export interface UnsentMessages extends Pick<
  UnsentSender,
  'add' | 'send' | 'discard' | 'lookAgain' | 'list'
> {
  // every message this browser holds, and each one this page posted
  readonly entries: readonly UnsentEntry[];
}

// The messages you wrote that nixie may not have, which the browser keeps over a reload.
export function useUnsentMessages(): UnsentMessages {
  const sender = use(UnsentContext);

  invariant(sender, 'an UnsentProvider wraps every page');

  const entries = useSyncExternalStore(sender.subscribe, sender.list);

  return {
    entries,
    list: sender.list,
    add: sender.add,
    send: sender.send,
    discard: sender.discard,
    lookAgain: sender.lookAgain,
  };
}
