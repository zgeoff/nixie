import type { OutputOf } from '@heynixie/contract';
import { useInfiniteQuery } from '@tanstack/react-query';
import { match } from 'ts-pattern';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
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
export function useMemoryPages(source: MemoryListSource) {
  const nixie = useNixieClient();
  const enabled = useMemoryReadGate();

  const pages = useInfiniteQuery({
    enabled,
    queryKey: [...buildOperationKey(OPERATIONS[source.kind]), 'pages', source],
    queryFn: (context) => readRowPage(nixie, source, context.pageParam),
    initialPageParam: firstPage,
    getNextPageParam: (last) => last.after ?? undefined,
  });

  return {
    isPending: pages.isPending,
    error: pages.error,
    rows: (pages.data?.pages ?? []).flatMap((page) => page.rows),
    sinceMs: pages.data?.pages[0]?.sinceMs ?? null,
    core: pages.data?.pages[0]?.core ?? null,
    hasMore: pages.hasNextPage,
    isLoadingMore: pages.isFetchingNextPage,
    loadMore: () => {
      void pages.fetchNextPage();
    },
  };
}

interface RowPage {
  readonly rows: readonly MemoryRow[];
  readonly after: string | null;

  // when the counts of the unused list start
  readonly sinceMs?: number | null;

  // how full the space for the pinned items is
  readonly core?: OutputOf<'memory.list'>['core'];
}

function readRowPage(
  nixie: NixieClient,
  source: MemoryListSource,
  cursor: string | null,
): Promise<RowPage> {
  const after = cursor === null ? {} : { after: cursor };

  return match(source)
    .with({ kind: 'state' }, async (from) => {
      const page = await runRead(nixie, 'memory.list', { state: from.state, ...after });

      return {
        rows: page.items.map((listed) => toMemoryRow(listed)),
        after: page.after,
        ...(from.state === 'pinned' ? { core: page.core } : {}),
      };
    })
    .with({ kind: 'unused' }, async () => {
      const page = await runRead(nixie, 'memory.list-unused', { days: UNUSED_DAYS, ...after });

      return {
        rows: page.items.map((item) => ({
          itemID: item.itemID,
          shortID: item.shortID,
          title: item.gist,
          meta: `${item.shortID} · ${item.topic} · ${item.usage}`,
          subject: item.subject,
          held: { version: item.version, state: 'active' as const },
        })),
        after: page.after,
        sinceMs: page.sinceMs,
      };
    })
    .with({ kind: 'self' }, async () => {
      const page = await runRead(nixie, 'memory.recall', {
        subjects: ['self'],
        limit: 50,
        ...after,
      });

      return toRecalledPage(page);
    })
    .with({ kind: 'topic' }, async (from) => {
      const page = await runRead(nixie, 'memory.recall', {
        topic: from.topic,
        ...(from.subject === null ? {} : { subjects: [from.subject] }),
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
      rows: opened.lines.map((line) => ({
        itemID: line.itemID,
        shortID: line.shortID,
        title: line.gist,
        meta: `${line.shortID} · ${line.topic}${line.isPinned ? ' · Pinned' : ''}`,
        subject: line.subject,
        held: { version: line.version, state: 'active' as const },
      })),
      after: opened.after,
    }))
    .with({ kind: 'topics' }, () => ({ rows: [], after: null }))
    .exhaustive();
}
