import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { notifyManager, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { buildActKey } from '../act/build-act-query.ts';
import { isReadCurrent } from '../act/is-read-current.ts';
import { readAgain } from '../act/read-again.ts';
import { collectWatchedOperations } from '../modules/collect-watched-operations.ts';
import { collectWatchedSubjectTypes } from '../modules/collect-watched-subject-types.ts';
import type { LiveWatch } from '../modules/types.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { buildSubjectNameKey } from '../subjects/build-subject-name-key.ts';
import type { OperationName } from '../types.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { CatchUpContext } from './catch-up-context.ts';
import { createLiveFeed } from './create-live-feed.ts';
import { createReadBatcher } from './create-read-batcher.ts';
import { LiveFeedContext } from './live-feed-context.ts';
import { subscribeToBrowserWake } from './subscribe-to-browser-wake.ts';

export interface LiveProviderProps {
  readonly children: ReactNode;
  readonly onRefused: () => void;
}

// The system views' own reads: open questions change with each question event, the pause with each
// hold or release, what keeps failing as an entry comes or goes, an opened action when one is
// edited, ends or is erased, and activity with any event, since every action writes one.
const systemWatches: readonly LiveWatch[] = [
  { eventKindPrefix: 'kernel.question-', operations: ['kernel.questions'] },
  { eventKindPrefix: 'kernel.held', operations: ['kernel.status'] },
  { eventKindPrefix: 'kernel.released', operations: ['kernel.status'] },
  { eventKindPrefix: 'kernel.worker-failing', operations: ['kernel.status'] },
  { eventKindPrefix: 'kernel.worker-recovered', operations: ['kernel.status'] },
  { eventKindPrefix: 'kernel.action-edited', operations: ['kernel.result'] },
  { eventKindPrefix: 'kernel.action-settled', operations: ['kernel.result'] },
  { eventKindPrefix: 'events.erased', operations: ['kernel.result'] },
  { eventKindPrefix: '', operations: ['kernel.activity'] },
];

// Activity changes on every event and reads up to 200 records a page, so a busy turn reads it at
// most once a second.
const batchedOperations: ReadonlySet<OperationName> = new Set(['kernel.activity']);

const batchDelayMs = 1000;

// The reads that show words a forget may have just erased. Each drops them as the erase arrives, so
// none stays on the page while the new read is on its way.
const erasableOperations: ReadonlySet<OperationName> = new Set(['kernel.result']);

// Holds the tab's one live stream above every page, so a route change keeps it open.
export function LiveProvider(props: LiveProviderProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const modules = useWebModules();

  const [batcher] = useState(() =>
    createReadBatcher({
      startTimer: nixie.startTimer,
      delayMs: batchDelayMs,
      read: (operation) => readWhenIdle(queryClient, buildActKey(operation)),
    }),
  );

  const [feed] = useState(() => {
    const watches = [...systemWatches, ...modules.flatMap((module) => module.watches ?? [])];

    return createLiveFeed({
      follow: (input, signal) => nixie.client.follow(input, { signal }),
      startTimer: nixie.startTimer,
      page: nixie.page,
      onRefused: props.onRefused,
      subscribeToWake: subscribeToBrowserWake,
      invalidate: async (eventKind) => {
        const reads = collectWatchedOperations(watches, eventKind).map(async (operation) => {
          if (eventKind !== null && batchedOperations.has(operation)) {
            batcher.schedule(operation);

            return true;
          }

          if (eventKind === 'events.erased' && erasableOperations.has(operation)) {
            await queryClient.resetQueries({ queryKey: buildActKey(operation) });

            return true;
          }

          return readAgain(queryClient, buildActKey(operation));
        });

        const isCurrent = await readNamesAfter(
          queryClient,
          reads,
          collectWatchedSubjectTypes(modules, eventKind),
        );

        return isCurrent;
      },
    });
  });

  const [isCatchingUp, setCatchingUp] = useState(() => feed.isCatchingUp());

  // The mark is drawn before the browser freezes the page, so the first frame that shows has it. It
  // goes only after what the reads brought is drawn, so no button turns on over an old state.
  useEffect(
    () =>
      feed.subscribeToCatchUp(() => {
        if (feed.isCatchingUp()) {
          flushSync(() => {
            setCatchingUp(true);
          });
        } else {
          notifyManager.schedule(() => {
            setCatchingUp(feed.isCatchingUp());
          });
        }
      }),
    [feed],
  );

  useEffect(() => feed.retain(), [feed]);
  useEffect(() => batcher.stop, [batcher]);

  return (
    <LiveFeedContext value={feed}>
      <CatchUpContext value={isCatchingUp}>{props.children}</CatchUpContext>
    </LiveFeedContext>
  );
}

// A batched read waits for a read in flight to end, so it never cancels one; the batch then tries
// again, and the next read holds the change.
function readWhenIdle(queryClient: QueryClient, queryKey: QueryKey): boolean {
  if (queryClient.isFetching({ queryKey }) > 0) {
    return false;
  }

  void queryClient.invalidateQueries({ queryKey });

  return true;
}

// A subject's name reads its module's shared reads, so it reads again only after them. Answers whether
// the page now shows what nixie holds, of both.
async function readNamesAfter(
  queryClient: QueryClient,
  reads: readonly Promise<boolean>[],
  types: readonly string[],
): Promise<boolean> {
  const current = await Promise.all(reads);

  const nameKeys = types.map((type) => buildSubjectNameKey(type));

  await Promise.all(nameKeys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));

  return current.every(Boolean) && nameKeys.every((key) => isReadCurrent(queryClient, key));
}
