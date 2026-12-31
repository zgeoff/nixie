import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { toWhoseInput } from '../../system/owners/to-whose-input.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { useMemoryReadGate } from './use-memory-read-gate.ts';

const firstPage: string | null = null;

const topicList = css({
  display: 'flex',
  flexWrap: 'wrap',
  gap: '2',
  listStyleType: 'none',
  '& li': {
    backgroundColor: 'surface',
    borderRadius: 'xl',
    paddingBlock: '2',
    paddingInline: '3',
    position: 'relative',
    maxWidth: 'full',
    _hover: { backgroundColor: 'slip' },
  },
});

const topicLink = css({
  fontFamily: 'name',
  fontWeight: 'semibold',
  _after: { content: '""', position: 'absolute', inset: '0' },
});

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

  const topics = (pages.data?.pages ?? []).flatMap((page) => page.topics);

  return (
    <section aria-label="Topics" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading}>Topics</h2>
      {pages.isPending ? <p className={pageStyles.muted}>Loading the topics…</p> : null}
      {pages.isError ? (
        <p role="alert">The topics did not load. {describeRequestError(pages.error)}</p>
      ) : null}
      {pages.isSuccess && topics.length === 0 ? (
        <p className={pageStyles.muted}>nixie remembers nothing about you yet.</p>
      ) : null}
      <ul className={topicList}>
        {topics.map((topic) => (
          <li key={`${topic.subject}/${topic.topic}`}>
            <Link
              className={topicLink}
              search={{
                topic: topic.topic,
                subject: topic.subject,
                ...(props.whose === undefined ? {} : { whose: props.whose }),
              }}
              to="/memory"
            >
              {topic.topic}
            </Link>{' '}
            <span className={pageStyles.muted}>
              {topic.count}
              {topic.subject === 'shared' ? ' · about you both' : ''}
            </span>
          </li>
        ))}
      </ul>
      {pages.hasNextPage ? (
        <button
          className={pageStyles.button}
          disabled={pages.isFetchingNextPage}
          onClick={() => {
            void pages.fetchNextPage();
          }}
          type="button"
        >
          {pages.isFetchingNextPage ? 'Loading…' : 'Show more topics'}
        </button>
      ) : null}
    </section>
  );
}
