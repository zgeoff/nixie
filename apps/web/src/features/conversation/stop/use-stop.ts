import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { runOperation } from '../../../system/act/run-operation.ts';
import type { Press } from '../../../system/act/types.ts';
import { usePress } from '../../../system/act/use-press.ts';
import { useLiveFeed } from '../../../system/live/use-live-feed.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { parseStoppedActions } from './parse-stopped-actions.ts';
import { readQueuedSends } from './read-queued-sends.ts';

export interface StopControl {
  readonly press: Press<'conversation.stop'>;
  readonly stop: () => void;

  // why the press did not go through, or null
  readonly error: Error | null;

  // the queue could not be read, so mail in it may still go
  readonly isQueueUnread: boolean;

  // the actions whose queued sends a Stop called off, as far as this page saw
  readonly stoppedActionIDs: ReadonlySet<string>;
}

// Stop ends the turn and calls off what the conversation has queued. The turn may queue more before
// it ends, so the page looks once more then. shown: what the page shows of the turn, or null.
export function useStop(shown: unknown, canStop: boolean): StopControl {
  const nixie = useNixieClient();
  const feed = useLiveFeed();
  const press = usePress('conversation.stop', shown);
  const [stoppedActionIDs, setStopped] = useState<ReadonlySet<string>>(new Set());
  const [isQueueUnread, setQueueUnread] = useState(false);
  const [isEndAwaited, setEndAwaited] = useState(false);

  useEffect(
    () =>
      feed.subscribe((event) => {
        const stopped = event.kind === 'event' ? parseStoppedActions(event.event) : [];

        if (stopped.length > 0) {
          setStopped((current) => new Set([...current, ...stopped]));
        }
      }),
    [feed],
  );

  const stop = useMutation({
    mutationFn: async () => {
      // the turn stops even when the queue can't be read
      const sends = await readQueuedSends(nixie).catch(() => []);

      await runOperation(press, { sends });
    },
    onSuccess: () => {
      setEndAwaited(true);
    },
  });

  const stopRest = useMutation({
    mutationFn: async (beforeMs: number) => {
      const sends = await readQueuedSends(nixie, beforeMs);

      if (sends.length > 0) {
        await runOperation(press, { sends });
      }
    },
    onSettled: (_done, error) => {
      setQueueUnread(error !== null);
    },
  });

  const mutateRest = stopRest.mutate;

  useEffect(() => {
    if (isEndAwaited && !canStop) {
      setEndAwaited(false);
      mutateRest(nixie.now());
    }
  }, [canStop, isEndAwaited, mutateRest, nixie]);

  return {
    press,
    stop: () => {
      setQueueUnread(false);

      stop.mutate();
    },
    error: stop.error,
    isQueueUnread,
    stoppedActionIDs,
  };
}
