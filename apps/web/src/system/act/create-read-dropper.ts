import type { Query, QueryClient, QueryFilters, QueryKey } from '@tanstack/react-query';

export interface ReadDropper {
  // Drops what the reads under the key held or asked for before a forget. A read that the page shows
  // keeps its words until its next answer, or until the page leaves it without one.
  readonly dropOldReads: (queryKey: QueryKey, filters?: Pick<QueryFilters, 'predicate'>) => void;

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
    dropOldReads: (queryKey, filters) => {
      // an answer still on its way may hold the state from before the forget
      void queryClient.cancelQueries({ queryKey, ...filters });

      for (const query of cache.findAll({ queryKey, ...filters })) {
        if (query.getObserversCount() === 0) {
          cache.remove(query);
        } else {
          answerCounts.set(query, query.state.dataUpdateCount);
        }
      }
    },
    start: () =>
      cache.subscribe((event) => {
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
