import type { QueryClient, QueryFilters, QueryKey } from '@tanstack/react-query';
import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { buildOperationKey } from '../act/build-operation-query.ts';
import { createReadDropper } from '../act/create-read-dropper.ts';
import { readAgain } from '../act/read-again.ts';
import { dropActivitySummary } from '../activity/drop-activity-summary.ts';
import { buildFileInfoKey } from '../files/build-file-info-key.ts';
import { dropFileBytes } from '../files/drop-file-bytes.ts';
import { dropListedFile } from '../files/omit-forgotten-files.ts';
import { useBrowserLock } from '../lock/use-browser-lock.ts';
import { buildFileMarksKey } from '../modules/build-file-marks-key.ts';
import { buildOfferStandingKey } from '../modules/build-offer-standing-key.ts';
import { collectWatchedCardOffers } from '../modules/collect-watched-card-offers.ts';
import { collectWatchedFileMarkers } from '../modules/collect-watched-file-markers.ts';
import { collectWatchedOperations } from '../modules/collect-watched-operations.ts';
import { collectWatchedSubjectTypes } from '../modules/collect-watched-subject-types.ts';
import type { LiveWatch } from '../modules/types.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { buildSubjectNameKey } from '../subjects/build-subject-name-key.ts';
import { FILE_SUBJECT_TYPE } from '../subjects/constants.ts';
import type { OperationName, WireEvent } from '../types.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { CatchUpContext } from './catch-up-context.ts';
import { ERASED_EVENT_KIND } from './constants.ts';
import { createLiveFeed } from './create-live-feed.ts';
import { createReadBatcher } from './create-read-batcher.ts';
import { LiveFeedContext } from './live-feed-context.ts';
import { subscribeToBrowserWake } from './subscribe-to-browser-wake.ts';
import { useCatchUp } from './use-catch-up.ts';

export interface LiveProviderProps {
  readonly children: ReactNode;
  readonly onRefused: () => void;

  // runs when nixie answers that this browser is locked
  readonly onLocked?: () => void;
}

// The system views' own reads. A held approval that nixie drops asks its question again. Activity
// changes only with an action, and each one writes events of its own. A pause holds sends and its end
// lets them go, which their results say.
const systemWatches: readonly LiveWatch[] = [
  // Approval cards open files even without the Files page. Each operation runs once per event.
  {
    eventKindPrefix: ERASED_EVENT_KIND,
    subjectPrefixes: [FILE_SUBJECT_TYPE],
    operations: ['files.open'],
  },

  // An open question can describe a record from any feature. Only the server knows what it read.
  { eventKindPrefix: ERASED_EVENT_KIND, operations: ['kernel.questions'] },
  { eventKindPrefix: 'kernel.question-', operations: ['kernel.questions'] },
  { eventKindPrefix: 'kernel.held-answer-dropped', operations: ['kernel.questions'] },
  { eventKindPrefix: 'kernel.held', operations: ['kernel.status', 'kernel.result'] },
  { eventKindPrefix: 'kernel.released', operations: ['kernel.status', 'kernel.result'] },
  { eventKindPrefix: 'kernel.worker-failing', operations: ['kernel.status'] },
  { eventKindPrefix: 'kernel.worker-recovered', operations: ['kernel.status'] },
  { eventKindPrefix: 'kernel.reach-ruled', operations: ['kernel.status'] },
  { eventKindPrefix: 'kernel.action-edited', operations: ['kernel.result'] },
  { eventKindPrefix: 'kernel.action-settled', operations: ['kernel.result'] },
  { eventKindPrefix: 'kernel.send-', operations: ['kernel.result'] },
  {
    eventKindPrefix: ERASED_EVENT_KIND,
    subjectPrefixes: ['kernel.'],
    operations: ['kernel.result'],
  },
  { eventKindPrefix: 'kernel.', operations: ['kernel.activity'] },
  {
    eventKindPrefix: ERASED_EVENT_KIND,
    subjectPrefixes: ['kernel.'],
    operations: ['kernel.activity'],
  },
];

// Activity changes on every action and reads up to 200 records a page, so a busy turn reads it at
// most once a second.
const batchedOperations: ReadonlySet<OperationName> = new Set(['kernel.activity']);

const batchDelayMs = 1000;

const sharedReads: Pick<QueryFilters, 'predicate'> = {
  predicate: (query) => query.meta?.['hasLiveReader'] !== true,
};

// Holds the tab's one live stream above every page, so a route change keeps it open.
export function LiveProvider(props: LiveProviderProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const modules = useWebModules();
  const lock = useBrowserLock();

  const [batcher] = useState(() =>
    createReadBatcher({
      startTimer: nixie.startTimer,
      delayMs: batchDelayMs,
      read: (operation) => readWhenIdle(queryClient, buildOperationKey(operation)),
    }),
  );

  const [dropper] = useState(() => createReadDropper(queryClient));

  const [feed] = useState(() => {
    const watches = [...systemWatches, ...modules.flatMap((module) => module.watches ?? [])];
    const batchedWatches = watches.filter((watch) => watch.batch === true);

    // Answers whether the page now shows what nixie holds.
    const readOperation = (operation: OperationName, event: WireEvent | null): Promise<boolean> => {
      if (event !== null && batchedOperations.has(operation)) {
        batcher.schedule(operation);

        return Promise.resolve(true);
      }

      // A burst can erase several actions or files. Each affected read was reset as its event arrived.
      if (
        (operation === 'kernel.result' || operation === 'files.open') &&
        event?.eventKind === ERASED_EVENT_KIND
      ) {
        return readAgain(queryClient, buildOperationKey(operation), {
          predicate: (query) => query.state.data === undefined,
        });
      }

      return readAgain(queryClient, buildOperationKey(operation), sharedReads);
    };

    // Drops the old reads of the operation, and of the names that come from it.
    const dropOld = (operation: OperationName): void => {
      dropper.dropOldReads(buildOperationKey(operation));

      for (const type of collectWatchedSubjectTypes(modules, operation)) {
        dropper.dropOldReads(buildSubjectNameKey(type));
      }

      for (const name of collectWatchedFileMarkers(modules, operation)) {
        dropper.dropOldReads(buildFileMarksKey(name));
      }

      for (const name of collectWatchedCardOffers(modules, operation)) {
        dropper.dropOldReads(buildOfferStandingKey(name));
      }
    };

    return createLiveFeed({
      follow: (input, signal) => nixie.client.follow(input, { signal }),
      show: (page, signal) => nixie.client.show(page, { signal }),
      lock,
      startTimer: nixie.startTimer,
      page: nixie.page,
      onRefused: props.onRefused,
      onLocked: props.onLocked ?? (() => {}),
      subscribeToWake: subscribeToBrowserWake,
      readers: collectWatchedOperations(watches, null).map((operation) => ({
        operation,
        shouldRead: (event) =>
          collectWatchedOperations(watches, event.eventKind, event.subject.type).includes(
            operation,
          ),
        shouldBatch: (event) =>
          collectWatchedOperations(batchedWatches, event.eventKind, event.subject.type).includes(
            operation,
          ),
        isReading: () =>
          queryClient.isFetching({
            queryKey: buildOperationKey(operation),
            type: 'active',
            ...sharedReads,
          }) > 0,
        dropOld: () => {
          if (operation === 'files.open') {
            dropper.dropOldReads(['file']);
            void queryClient.resetQueries({ queryKey: ['file'] });
            dropWords(queryClient, buildOperationKey(operation));
          }

          dropOld(operation);
        },
        dropErased: (event) => {
          if (operation === 'files.open') {
            dropFileBytes(queryClient, event.subject.id);

            dropper.dropOldReads(buildFileInfoKey(event.subject.id));

            dropWords(queryClient, buildFileInfoKey(event.subject.id));
          } else if (operation === 'kernel.result') {
            dropWords(queryClient, [
              ...buildOperationKey(operation),
              { actionID: event.subject.id },
            ]);
          } else {
            dropOld(operation);

            if (operation === 'kernel.activity' && event.subject.type === 'kernel.action') {
              dropActivitySummary(queryClient, event.subject.id);
            }

            if (operation === 'files.list' && event.subject.type === FILE_SUBJECT_TYPE) {
              dropListedFile(queryClient, event.subject.id);
            }
          }
        },
        read: async (event) => {
          const isCurrent = await readOperation(operation, event);

          // A subject's name reads its module's shared reads, so it reads again only after them. A
          // first read of it in flight may hold the name from before the change, so it starts over.
          const names = collectWatchedSubjectTypes(modules, operation).map((type) =>
            readAgain(queryClient, buildSubjectNameKey(type)),
          );

          // So does a module's mark on a file.
          for (const name of collectWatchedFileMarkers(modules, operation)) {
            void queryClient.invalidateQueries({ queryKey: buildFileMarksKey(name) });
          }

          // So does how an offer on a card stands. A first read of it in flight may hold the list from
          // before the change, so it starts over.
          for (const name of collectWatchedCardOffers(modules, operation)) {
            void readAgain(queryClient, buildOfferStandingKey(name));
          }

          await Promise.all(names);

          return isCurrent;
        },
      })),
    });
  });

  const catchUp = useCatchUp(feed);

  useEffect(() => dropper.start(), [dropper]);
  useEffect(() => feed.retain(), [feed]);
  useEffect(() => batcher.stop, [batcher]);

  return (
    <LiveFeedContext value={feed}>
      <CatchUpContext value={catchUp}>{props.children}</CatchUpContext>
    </LiveFeedContext>
  );
}

// A batched read waits for a read in flight to end, so it never cancels one; the batch then tries
// again, and the next read holds the change.
function readWhenIdle(queryClient: QueryClient, queryKey: QueryKey): boolean {
  if (queryClient.isFetching({ queryKey, type: 'active', ...sharedReads }) > 0) {
    return false;
  }

  void queryClient.invalidateQueries({ queryKey, ...sharedReads });

  return true;
}

// Empties each read under the key, and cancels one in flight, without reading again.
function dropWords(queryClient: QueryClient, queryKey: QueryKey): void {
  for (const query of queryClient.getQueryCache().findAll({ queryKey })) {
    query.reset();
  }
}
