import type { OutputOf } from '@heynixie/contract';
import { useInfiniteQuery } from '@tanstack/react-query';
import { match } from 'ts-pattern';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { toWhoseInput } from '../../system/owners/to-whose-input.ts';
import type { NixieClient } from '../../system/types.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { UNUSED_DAYS } from './constants.ts';
import { toItemRow, toMemoryRow } from './to-memory-row.ts';
import type { MemoryListState, MemoryRow, MemorySubject } from './types.ts';
import { useMemoryReadGate } from './use-memory-read-gate.ts';

// What a list of the page holds, by the read that answers it.
export type MemoryListSource =
  | { readonly kind: 'state'; readonly state: MemoryListState }
  | { readonly kind: 'unused' }
  | { readonly kind: 'self' }
  | { readonly kind: 'topic'; readonly topic: string; readonly subject: MemorySubject | null };

const firstPage: string | null = null;

const OPERATIONS = {
  state: 'memory.list',
  unused: 'memory.list-unused',
  self: 'memory.recall',
  topic: 'memory.recall',
} as const;

// A list, a page at a time. Its key starts with the operation, so a live event reads it again.
export function useMemoryPages(source: MemoryListSource, whose: string | undefined) {
  const nixie = useNixieClient();
  const enabled = useMemoryReadGate();

  const pages = useInfiniteQuery({
    enabled,
    queryKey: [...buildOperationKey(OPERATIONS[source.kind]), 'pages', source, whose ?? null],
    queryFn: (context) => readRowPage(nixie, { source, whose }, context.pageParam),
    initialPageParam: firstPage,
    getNextPageParam: (last) => last.after ?? undefined,
  });

  return {
    // the read of the list itself, apart from that of a next page
    read: {
      isPending: pages.isPending,
      isError: pages.isError && !pages.isFetchNextPageError,
      isFetching: pages.isFetching,
      error: pages.error,
      refetch: pages.refetch,
    },
    moreError: pages.isFetchNextPageError ? pages.error : null,
    hasLoaded: pages.data !== undefined,
    rows: (pages.data?.pages ?? []).flatMap((page) => page.rows),
    total: pages.data?.pages[0]?.total ?? null,
    sinceMs: pages.data?.pages[0]?.sinceMs ?? null,
    hasMore: pages.hasNextPage,
    isLoadingMore: pages.isFetchingNextPage,
    loadMore: () => {
      void pages.fetchNextPage();
    },
  };
}

interface RowPage {
  readonly rows: readonly MemoryRow[];
  readonly total?: number;
  readonly after: string | null;

  // when the counts of the unused list start
  readonly sinceMs?: number | null;
}

interface RowRead {
  readonly source: MemoryListSource;
  readonly whose: string | undefined;
}

function readRowPage(nixie: NixieClient, read: RowRead, cursor: string | null): Promise<RowPage> {
  const after = cursor === null ? {} : { after: cursor };
  const whose = toWhoseInput(read.whose);

  return match(read.source)
    .with({ kind: 'state' }, async (from) => {
      const page = await runRead(nixie, 'memory.list', { state: from.state, ...whose, ...after });

      return {
        rows: page.items.map((listed) => toMemoryRow(listed)),
        total: page.total,
        after: page.after,
      };
    })
    .with({ kind: 'unused' }, async () => {
      const page = await runRead(nixie, 'memory.list-unused', {
        days: UNUSED_DAYS,
        ...whose,
        ...after,
      });

      return {
        rows: page.items.map((item) => ({
          itemID: item.itemID,
          shortID: item.shortID,
          title: item.gist,
          topic: item.topic,
          meta: item.usage,
          subject: item.subject,
          held: { version: item.version, state: 'active' as const },
          owned: { agentID: item.agentID, isSystem: item.isSystem },
        })),
        after: page.after,
        sinceMs: page.sinceMs,
        total: page.total,
      };
    })
    .with({ kind: 'self' }, async () => {
      const page = await runRead(nixie, 'memory.recall', {
        subjects: ['self'],
        limit: 50,
        ...whose,
        ...after,
      });

      return toRecalledPage(page);
    })
    .with({ kind: 'topic' }, async (from) => {
      const page = await runRead(nixie, 'memory.recall', {
        topic: from.topic,
        ...(from.subject === null ? {} : { subjects: [from.subject] }),
        ...whose,
        ...after,
      });

      return toRecalledPage(page);
    })
    .exhaustive();
}

function toRecalledPage(page: OutputOf<'memory.recall'>): RowPage {
  return match(page)
    .with({ kind: 'recalled' }, (recalled) => ({
      rows: recalled.items.map((item) => toItemRow(item)),
      after: recalled.after,
    }))
    .with({ kind: 'topic' }, (opened) => ({
      total: opened.total,
      rows: opened.lines.map((line) => ({
        itemID: line.itemID,
        shortID: line.shortID,
        title: line.gist,
        topic: line.topic,
        subject: line.subject,
        held: { version: line.version, state: 'active' as const },
        owned: { agentID: line.agentID, isSystem: line.isSystem },
      })),
      after: opened.after,
    }))
    .with({ kind: 'topics' }, () => ({ rows: [], after: null }))
    .exhaustive();
}
