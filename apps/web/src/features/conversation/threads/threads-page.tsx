import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../../styled-system/css';
import { describeRequestError } from '../../../system/errors/describe-request-error.ts';
import { useWebModules } from '../../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import { SCHEDULED_THREADS_MODULE, SCHEDULED_THREADS_PATH } from '../schedule/constants.ts';
import { ThreadSettings } from '../settings/thread-settings.tsx';
import { buildThreadPath } from './build-thread-path.ts';
import { ThreadParticipants } from './thread-participants.tsx';
import { ThreadPin } from './thread-pin.tsx';
import { useThreadAgents } from './use-thread-agents.ts';
import { useThreadList } from './use-thread-list.ts';
import { useThreadPins } from './use-thread-pins.ts';

const header = css({
  display: 'flex',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '3',
  alignItems: 'center',
});

const row = css({
  display: 'flex',
  gap: '3',
  alignItems: 'center',
  borderBottomWidth: '1px',
  borderColor: 'border',
  paddingBlock: '2',
});

const information = css({
  display: 'flex',
  flexDirection: 'column',
  flex: '1',
  gap: '1',
  minWidth: '0',
  paddingBlock: '2',
  color: 'text',
});

const subject = css({
  fontFamily: 'name',
  fontWeight: 'semibold',
  fontSize: 'lg',
  _hover: { color: 'link' },
});

export function ThreadsPage(): ReactNode {
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const [isSettingsOpen, setSettingsOpen] = useState(false);
  const agents = useThreadAgents().agents ?? [];
  const hasSchedules = useWebModules().some((module) => module.name === SCHEDULED_THREADS_MODULE);
  const pins = useThreadPins();
  const list = useThreadList(query, 'archive');
  const threads = list.threads;
  const rows = list.rows;

  const names = new Map(
    agents.flatMap((agent) => (agent.name === null ? [] : [[agent.agentID, agent.name] as const])),
  );

  // The first row waits for the list, because a row that moves as the list loads loses your click.
  const showsOriginal = query === '' && !threads.isPending && !rows.has(CONVERSATION_THREAD_ID);

  const visible = showsOriginal
    ? [
        { threadID: CONVERSATION_THREAD_ID, subject: 'Conversation', participants: [] },
        ...rows.values(),
      ]
    : [...rows.values()];

  return (
    <main className={pageStyles.page}>
      <div className={header}>
        <h1 className={pageStyles.heading}>Threads</h1>
        <div className={pageStyles.actions}>
          {hasSchedules ? (
            <Link className={pageStyles.link} to={SCHEDULED_THREADS_PATH}>
              Scheduled threads
            </Link>
          ) : null}
          <Link className={pageStyles.button} to="/threads/new">
            New thread
          </Link>
        </div>
      </div>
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
          placeholder="Find a thread by subject"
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
      {query !== '' && threads.isSuccess && rows.size === 0 ? <p>No threads found.</p> : null}
      {pins.error === null ? null : <p role="alert">{pins.error}</p>}
      <ul aria-label="Threads" className={pageStyles.list}>
        {visible.map((thread) => (
          <li className={row} key={thread.threadID}>
            <div className={information}>
              <Link className={subject} to={buildThreadPath(thread.threadID)}>
                {thread.subject}
              </Link>
              <ThreadParticipants names={names} participants={thread.participants} />
            </div>
            {thread.threadID === CONVERSATION_THREAD_ID ? null : (
              <ThreadPin
                threadID={thread.threadID}
                subject={thread.subject}
                isPinned={pins.ids.includes(thread.threadID)}
                onChange={pins.updatePin}
              />
            )}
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
