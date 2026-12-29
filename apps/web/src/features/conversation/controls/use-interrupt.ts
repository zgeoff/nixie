import { useMutation } from '@tanstack/react-query';
import { runOperation } from '../../../system/act/run-operation.ts';
import type { Press } from '../../../system/act/types.ts';
import { usePress } from '../../../system/act/use-press.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';

export interface InterruptControl {
  readonly press: Press<'agent.interrupt'>;
  readonly interrupt: () => void;

  // why the press did not go through, or null
  readonly error: Error | null;
}

// Ends the turn the page shows, and cancels nothing it queued. shown tells the turn from the next
// one, and is null when none shows.
export function useInterrupt(shown: unknown, threadID = CONVERSATION_THREAD_ID): InterruptControl {
  const press = usePress('agent.interrupt', shown);

  const sent = useMutation({
    mutationFn: () => runOperation(press, { threadID }),
  });

  return {
    press,
    interrupt: () => {
      sent.mutate();
    },
    error: sent.error,
  };
}
