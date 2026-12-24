import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { runOperation } from '../../../system/act/run-operation.ts';
import type { Press } from '../../../system/act/types.ts';
import { usePress } from '../../../system/act/use-press.ts';
import { useLiveFeed } from '../../../system/live/use-live-feed.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { parseStoppedActions } from './parse-stopped-actions.ts';
import { readQueuedSends } from './read-queued-sends.ts';
import { readTurnEnd } from './read-turn-end.ts';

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

export interface ShownTurn {
  // what tells it from the next one, or null when none shows
  readonly identity: unknown;

  // null while the turn waits for its model
  readonly turnID: string | null;
}

// Stop ends the turn and calls off what the conversation has queued. The turn may queue more before
// it ends, so the page looks once more then, and leaves alone what a later turn queued.
export function useStop(shown: ShownTurn): StopControl {
  const nixie = useNixieClient();
  const feed = useLiveFeed();
  const press = usePress('conversation.stop', shown.identity);
  const [stoppedActionIDs, setStopped] = useState<ReadonlySet<string>>(new Set());
  const [isQueueUnread, setQueueUnread] = useState(false);
  const [awaited, setAwaited] = useState<ShownTurn | null>(null);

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

  const stop = useMutation<void, Error, ShownTurn>({
    mutationFn: async () => {
      // the turn stops even when the queue can't be read
      const sends = await readQueuedSends(nixie).catch(() => []);

      await runOperation(press, { sends });
    },
    onSuccess: (_done, stopped) => {
      setAwaited(stopped);
    },
  });

  const stopRest = useMutation({
    mutationFn: async (stopped: ShownTurn) => {
      const endedAtMs = stopped.turnID === null ? null : await readTurnEnd(nixie, stopped.turnID);

      const sends = await readQueuedSends(nixie, endedAtMs ?? nixie.now());

      if (sends.length > 0) {
        await runOperation(press, { sends });
      }
    },
    onSettled: (_done, error) => {
      setQueueUnread(error !== null);
    },
  });

  const mutateRest = stopRest.mutate;
  const identity = shown.identity;

  // The next turn can begin before the page draws that this one ended.
  useEffect(() => {
    if (awaited !== null && identity !== awaited.identity) {
      setAwaited(null);
      mutateRest(awaited);
    }
  }, [awaited, identity, mutateRest]);

  return {
    press,
    stop: () => {
      setQueueUnread(false);

      stop.mutate(shown);
    },
    error: stop.error,
    isQueueUnread,
    stoppedActionIDs,
  };
}
