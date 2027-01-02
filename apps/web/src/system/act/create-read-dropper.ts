import type { Query, QueryClient, QueryKey } from '@tanstack/react-query';

export interface ReadDropper {
  // Drops what the reads under the key held or asked for before a forget. A read that the page shows
  // keeps its words until its next answer, or until the page leaves it without one. With
  // `hidesOldOnFailure` in its meta, the read also loses them once its next answer fails.
  readonly dropOldReads: (queryKey: QueryKey) => void;

  // watches for the page leaving a read, until the returned function runs
  readonly start: () => () => void;
}

// A page you left keeps its reads for some minutes, and a change reads only what is on the page again,
// so a later visit would show what they still hold.
export function createReadDropper(queryClient: QueryClient): ReadDropper {
  const cache = queryClient.getQueryCache();

  // how many answers each shown read had when it was last dropped
  const answerCounts = new WeakMap<Query, number>();

  const isOld = (query: Query): boolean => answerCounts.get(query) === query.state.dataUpdateCount;

  return {
    dropOldReads: (queryKey) => {
      // A page with its own live reader knows which events invalidate its pending request.
      void queryClient.cancelQueries({
        queryKey,
        predicate: (query) => query.meta?.['hasLiveReader'] !== true,
      });

      for (const query of cache.findAll({ queryKey })) {
        if (query.getObserversCount() === 0) {
          cache.remove(query);
        } else {
          answerCounts.set(query, query.state.dataUpdateCount);
        }
      }
    },
    start: () =>
      cache.subscribe((event) => {
        if (event.type === 'updated' && event.action.type === 'error') {
          const failed = cache.get(event.query.queryHash);

          if (failed !== undefined && isOld(failed) && shouldHideOldOnFailure(failed)) {
            failed.setState({ data: undefined, dataUpdatedAt: 0 });
          }

          return;
        }

        const query =
          event.type === 'observerRemoved' ? cache.get(event.query.queryHash) : undefined;

        if (query === undefined || query.getObserversCount() > 0 || !isOld(query)) {
          return;
        }

        // The next page may show the same read, and takes it over within this turn. That page then
        // starts empty and reads for itself.
        queueMicrotask(() => {
          if (!isOld(query)) {
            return;
          }

          answerCounts.delete(query);

          if (query.getObserversCount() === 0) {
            cache.remove(query);
          } else {
            void queryClient.resetQueries({ queryKey: query.queryKey, exact: true });
          }
        });
      }),
  };
}

function shouldHideOldOnFailure(query: Query): boolean {
  return query.observers.some((observer) => observer.options.meta?.['hidesOldOnFailure'] === true);
}
