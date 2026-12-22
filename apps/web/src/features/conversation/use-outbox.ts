import { useEffect, useRef, useState } from 'react';
import { runRead } from '../../system/act/run-read.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { useLiveFeed } from '../../system/live/use-live-feed.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildPostInput } from './build-post-input.ts';
import { pickRetryDelay } from './pick-retry-delay.ts';
import { pickSendOutcome } from './pick-send-outcome.ts';
import type { OutboxEntry } from './types.ts';

export interface Outbox {
  readonly entries: readonly OutboxEntry[];

  // the newest message this tab sent that nixie took since the stream last opened
  readonly sentMessageID: string | null;
  readonly add: (text: string) => void;
  readonly retry: (clientMessageID: string) => void;
  readonly discard: (clientMessageID: string) => void;

  // the words in the composer that the owner has not sent yet
  readonly draft: string;
  readonly setDraft: (draft: string) => void;
}

// The messages this tab sends. A send that nixie never answered retries on its own, with the same
// key, so nixie posts it once however often it arrives. A refusal waits for the owner.
export function useOutbox(onSignedOut: () => void): Outbox {
  const nixie = useNixieClient();
  const feed = useLiveFeed();
  const [entries, setEntries] = useState<readonly OutboxEntry[]>([]);
  const [sentMessageID, setSentMessageID] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const isCatchingUp = useCatchingUp();
  const isHeld = useRef(isCatchingUp);
  const waiting = useRef<OutboxEntry[]>([]);
  const isDraining = useRef(false);
  const openings = useRef(0);
  const retries = useRef(new Map<string, () => void>());
  const latest = useRef(entries);

  latest.current = entries;
  isHeld.current = isCatchingUp;

  const update = (clientMessageID: string, change: Partial<OutboxEntry>): void => {
    setEntries((current) =>
      current.map((entry) =>
        entry.clientMessageID === clientMessageID ? { ...entry, ...change } : entry,
      ),
    );
  };

  const stopRetry = (clientMessageID: string): void => {
    retries.current.get(clientMessageID)?.();
    retries.current.delete(clientMessageID);
  };

  const send = async (entry: OutboxEntry): Promise<void> => {
    stopRetry(entry.clientMessageID);
    update(entry.clientMessageID, { status: 'sending' });

    const opening = openings.current;

    try {
      const sent = await runRead(nixie, 'conversation.post', buildPostInput(entry));

      update(entry.clientMessageID, { status: 'sent', messageID: sent.messageID });

      // The turn may have ended before a stream that opened since could tell of it.
      if (opening === openings.current) {
        setSentMessageID(sent.messageID);
      }
    } catch (error) {
      const outcome = pickSendOutcome(error);

      if (outcome.status === 'signed-out') {
        onSignedOut();

        return;
      }

      if (outcome.status === 'unknown') {
        update(entry.clientMessageID, { status: 'unknown', reason: outcome.reason });

        return;
      }

      if (outcome.status === 'refused') {
        update(entry.clientMessageID, {
          status: 'refused',
          reason: outcome.reason,
          isHeld: outcome.isHeld,
        });

        return;
      }

      const failures = entry.failures + 1;
      const delayMs = pickRetryDelay(failures);

      update(entry.clientMessageID, { status: 'failed', failures, retryAt: nixie.now() + delayMs });

      retries.current.set(
        entry.clientMessageID,
        nixie.startTimer(() => {
          retries.current.delete(entry.clientMessageID);
          void send({ ...entry, failures });
        }, delayMs),
      );
    }
  };

  const sendRef = useRef(send);

  sendRef.current = send;

  // The messages written while the page caught up go one at a time, so they keep their order. A page
  // that hides and comes back during a send leaves the rest to the drain that still runs.
  useEffect(() => {
    const drainWaiting = async (): Promise<void> => {
      isDraining.current = true;

      while (!isHeld.current) {
        const next = waiting.current.shift();

        if (next === undefined) {
          break;
        }

        await sendRef.current(next);
      }

      isDraining.current = false;
    };

    if (!isCatchingUp && !isDraining.current) {
      void drainWaiting();
    }
  }, [isCatchingUp]);

  // A phone that slept may have missed the moment the API came back, so a wake retries each paused
  // send at once.
  useEffect(() => {
    const pending = retries.current;

    const drainRetries = (): void => {
      if (globalThis.document.visibilityState !== 'visible') {
        return;
      }

      for (const entry of latest.current) {
        if (entry.status === 'failed' && pending.has(entry.clientMessageID)) {
          void sendRef.current(entry);
        }
      }
    };

    globalThis.addEventListener('online', drainRetries);
    globalThis.document.addEventListener('visibilitychange', drainRetries);

    return () => {
      globalThis.removeEventListener('online', drainRetries);
      globalThis.document.removeEventListener('visibilitychange', drainRetries);

      for (const stop of pending.values()) {
        stop();
      }

      pending.clear();

      waiting.current = [];
    };
  }, []);

  // A turn that ended while the stream was away leaves no word of its end. The stream tells of a turn
  // that still runs right after it opens, so no earlier send waits on its own.
  useEffect(
    () =>
      feed.subscribe((event) => {
        if (event.kind === 'opened') {
          openings.current += 1;

          setSentMessageID(null);
        }
      }),
    [feed],
  );

  // The outbox lives in this page alone, so leaving it with a send still owed loses the words.
  const hasUnsent = entries.some(
    (entry) =>
      entry.status === 'waiting' || entry.status === 'sending' || entry.status === 'failed',
  );

  useEffect(() => {
    const warn = (event: Event): void => {
      event.preventDefault();
    };

    if (hasUnsent) {
      globalThis.addEventListener('beforeunload', warn);
    }

    return () => {
      globalThis.removeEventListener('beforeunload', warn);
    };
  }, [hasUnsent]);

  return {
    entries,
    sentMessageID,
    draft,
    setDraft,
    add: (text) => {
      const isWaiting = isCatchingUp || isDraining.current || waiting.current.length > 0;

      const entry: OutboxEntry = {
        clientMessageID: crypto.randomUUID(),
        text,
        zone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
        writtenAtMs: nixie.now(),
        status: isWaiting ? 'waiting' : 'sending',
        failures: 0,
      };

      setEntries((current) => [...current, entry]);

      if (isWaiting) {
        waiting.current.push(entry);
      } else {
        void send(entry);
      }
    },
    retry: (clientMessageID) => {
      const entry = latest.current.find(
        (candidate) => candidate.clientMessageID === clientMessageID,
      );

      if (entry !== undefined) {
        void send(entry);
      }
    },
    discard: (clientMessageID) => {
      stopRetry(clientMessageID);
      setEntries((current) => current.filter((entry) => entry.clientMessageID !== clientMessageID));
    },
  };
}
