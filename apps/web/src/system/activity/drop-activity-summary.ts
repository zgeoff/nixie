import type { OutputOf } from '@heynixie/contract';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import { buildOperationKey } from '../act/build-operation-query.ts';

type Page = OutputOf<'kernel.activity'>;

// A failed refresh leaves every loaded page visible. Remove just the erased action's words.
export function dropActivitySummary(client: QueryClient, actionID: string): void {
  const queryKey = buildOperationKey('kernel.activity');
  const pages = [...queryKey, 'pages'];

  const withoutSummary = (page: Page): Page => ({
    ...page,
    records: page.records.map((row) => (row.id === actionID ? { ...row, summary: null } : row)),
  });

  void client.cancelQueries({
    queryKey,
    predicate: (query) => query.meta?.['hasLiveReader'] !== true,
  });

  client.setQueriesData<InfiniteData<Page>>(
    { queryKey: pages },
    (list) => list && { ...list, pages: list.pages.map(withoutSummary) },
  );

  client.setQueriesData<Page>(
    { queryKey, predicate: (query) => typeof query.queryKey[2] === 'object' },
    (page) => page && withoutSummary(page),
  );
}
