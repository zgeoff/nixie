import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { runRead } from '../../../system/act/run-read.ts';
import { describeRequestError } from '../../../system/errors/describe-request-error.ts';
import { useWebModules } from '../../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { SCHEDULED_THREADS_MODULE, SCHEDULED_THREADS_PATH } from '../schedule/constants.ts';
import { ThreadSettings } from '../settings/thread-settings.tsx';
import { buildThreadPath } from './build-thread-path.ts';
import { ThreadParticipants } from './thread-participants.tsx';
import { useThreadAgents } from './use-thread-agents.ts';

const firstPage: string | null = null;

export function ThreadsPage(): ReactNode {
  const nixie = useNixieClient();
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const [isSettingsOpen, setSettingsOpen] = useState(false);
  const agents = useThreadAgents().agents ?? [];
  const hasSchedules = useWebModules().some((module) => module.name === SCHEDULED_THREADS_MODULE);
  const operation = query === '' ? 'conversation.list' : 'conversation.find';

  const threads = useInfiniteQuery({
    queryKey: [...buildOperationKey(operation), query],
    queryFn: (context) => {
      const cursor = context.pageParam === null ? {} : { cursor: context.pageParam };

      return query === ''
        ? runRead(nixie, 'conversation.list', cursor)
        : runRead(nixie, 'conversation.find', { ...cursor, query });
    },
    initialPageParam: firstPage,
    getNextPageParam: (page) => page.next,
  });

  const rows = [
    ...new Map(
      threads.data?.pages.flatMap((page) =>
        page.items.map((thread) => [thread.threadID, thread] as const),
      ),
    ).values(),
  ];

  const names = new Map(
    agents.flatMap((agent) => (agent.name === null ? [] : [[agent.agentID, agent.name] as const])),
  );

  // The first row waits for the list, because a row that moves as the list loads loses your click.
  const showsOriginal =
    query === '' &&
    !threads.isPending &&
    !rows.some((row) => row.threadID === CONVERSATION_THREAD_ID);

  const visible = showsOriginal
    ? [{ threadID: CONVERSATION_THREAD_ID, subject: 'Conversation', participants: [] }, ...rows]
    : rows;

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Threads</h1>
      <Link className={pageStyles.link} to="/threads/new">
        New thread
      </Link>
      {hasSchedules ? (
        <Link className={pageStyles.link} to={SCHEDULED_THREADS_PATH}>
          Scheduled threads
        </Link>
      ) : null}
      <form
        className={pageStyles.form}
        role="search"
        onSubmit={(event) => {
          event.preventDefault();

          setQuery(draft.trim());
        }}
      >
        <input
          aria-label="Thread subject"
          onChange={(event) => {
            setDraft(event.currentTarget.value);
          }}
          value={draft}
        />
        <button className={pageStyles.button} type="submit">
          Find threads
        </button>
      </form>
      {threads.isError ? (
        <p role="alert">
          The threads did not load. {describeRequestError(threads.error)}{' '}
          <button
            className={pageStyles.button}
            type="button"
            onClick={() => {
              void threads.refetch();
            }}
          >
            Load them again
          </button>
        </p>
      ) : null}
      {threads.isPending ? <p role="status">Loading threads…</p> : null}
      {query !== '' && threads.isSuccess && rows.length === 0 ? <p>No threads found.</p> : null}
      <ul aria-label="Threads" className={pageStyles.list}>
        {visible.map((thread) => (
          <li className={pageStyles.row} key={thread.threadID}>
            <Link className={pageStyles.link} to={buildThreadPath(thread.threadID)}>
              {thread.subject}
            </Link>
            <ThreadParticipants names={names} participants={thread.participants} />
          </li>
        ))}
      </ul>
      {threads.hasNextPage ? (
        <button
          className={pageStyles.button}
          disabled={threads.isFetchingNextPage}
          type="button"
          onClick={() => {
            void threads.fetchNextPage();
          }}
        >
          Show more threads
        </button>
      ) : null}
      <details
        onToggle={(event) => {
          setSettingsOpen(event.currentTarget.open);
        }}
      >
        <summary className={pageStyles.link}>Thread settings</summary>
        {isSettingsOpen ? <ThreadSettings /> : null}
      </details>
    </main>
  );
}
