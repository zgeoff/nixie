import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { TopicList } from '../../system/design/topic-list/topic-list.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { toWhoseInput } from '../../system/owners/to-whose-input.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { useMemoryReadGate } from './use-memory-read-gate.ts';

const overviewLimit = 14;
const firstPage: string | null = null;

export interface MemoryTopicsProps {
  readonly whose: string | undefined;
}

// Every topic of what nixie knows about you, and about you both, with how many items it holds.
export function MemoryTopics(props: MemoryTopicsProps): ReactNode {
  const nixie = useNixieClient();
  const enabled = useMemoryReadGate();

  const pages = useInfiniteQuery({
    enabled,
    queryKey: [...buildOperationKey('memory.recall'), 'topics', props.whose ?? null],
    queryFn: async (context) => {
      const page = await runRead(nixie, 'memory.recall', {
        topics: true,
        subjects: ['owner', 'shared'],
        ...toWhoseInput(props.whose),
        ...(context.pageParam === null ? {} : { after: context.pageParam }),
      });

      return page.kind === 'topics' ? page : { topics: [], after: null };
    },
    initialPageParam: firstPage,
    getNextPageParam: (last) => last.after ?? undefined,
  });

  const [isExpanded, setExpanded] = useState(false);
  const loaded = (pages.data?.pages ?? []).flatMap((page) => page.topics);
  const isShort = !isExpanded && loaded.length > overviewLimit;
  const topics = isShort ? loaded.slice(0, overviewLimit) : loaded;

  return (
    <section aria-label="Topics" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading}>Topics</h2>
      {pages.isPending ? <p className={pageStyles.muted}>Loading the topics…</p> : null}
      {pages.isError ? (
        <div className={pageStyles.actions}>
          <p role="alert">The topics did not load. {describeRequestError(pages.error)}</p>
          {pages.isFetchNextPageError ? null : (
            <button
              type="button"
              className={pageStyles.button}
              onClick={() => {
                void pages.refetch();
              }}
            >
              Reload topics
            </button>
          )}
        </div>
      ) : null}
      {pages.isSuccess && topics.length === 0 ? (
        <p className={pageStyles.muted}>nixie remembers nothing about you yet.</p>
      ) : null}
      <TopicList
        topics={topics.map((topic) => ({
          id: `${topic.subject}/${topic.topic}`,
          count: topic.subject === 'shared' ? `${topic.count} · about you both` : topic.count,
          link: (
            <Link
              search={{
                topic: topic.topic,
                subject: topic.subject,
                ...(props.whose === undefined ? {} : { whose: props.whose }),
              }}
              to="/memory"
            >
              {topic.topic}
            </Link>
          ),
        }))}
      />
      {isShort || pages.hasNextPage ? (
        <button
          className={pageStyles.button}
          disabled={pages.isFetchingNextPage}
          onClick={() => {
            setExpanded(true);

            if (!isShort) {
              void pages.fetchNextPage();
            }
          }}
          type="button"
        >
          {pages.isFetchingNextPage ? 'Loading…' : 'Show more topics'}
        </button>
      ) : null}
    </section>
  );
}
