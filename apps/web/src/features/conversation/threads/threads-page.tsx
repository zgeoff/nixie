import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css, cx } from '../../../styled-system/css';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import { SegmentedControl } from '../../../system/design/segmented-control/segmented-control.tsx';
import { describeRequestError } from '../../../system/errors/describe-request-error.ts';
import { useWebModules } from '../../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import { SCHEDULED_THREADS_MODULE, SCHEDULED_THREADS_PATH } from '../schedule/constants.ts';
import type { ThreadID } from '../types.ts';
import { NewThreadLink } from './new-thread-link.tsx';
import { ThreadRows } from './thread-rows.tsx';
import { ThreadSearch } from './thread-search.tsx';
import type { ThreadRead } from './types.ts';
import { useThreadAgents } from './use-thread-agents.ts';
import { useThreadList } from './use-thread-list.ts';
import { useThreadPins } from './use-thread-pins.ts';
import { useThreadSummary } from './use-thread-summary.ts';

const header = css({
  display: 'flex',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '3',
  alignItems: 'center',
});

const tools = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  '& form': { flex: '1 1 16rem' },
  '& > div': { flexGrow: '1' },
  gap: '3',
  backgroundColor: 'canvas',
  paddingBlock: '3',
  marginBlock: '-2',
  borderBottomWidth: '1px',
  borderColor: 'border',
  flexShrink: '0',
});

const views = [
  { label: 'All', value: 'all' },
  { label: 'Pinned', value: 'pinned' },
] as const;

export function ThreadsPage(): ReactNode {
  const [view, setView] = useState<'all' | 'pinned'>('all');
  const [query, setQuery] = useState('');
  const agents = useThreadAgents().agents ?? [];
  const modules = useWebModules();
  const hasConversation = modules.some((module) => module.name === 'conversation');
  const hasSchedules = modules.some((module) => module.name === SCHEDULED_THREADS_MODULE);
  const pins = useThreadPins();
  const list = useThreadList(query, 'archive');
  const threads = list.threads;

  const rows = new Map<ThreadID, ThreadRead['thread']>(list.rows);

  const names = new Map(
    agents.flatMap((agent) => (agent.name === null ? [] : [[agent.agentID, agent.name] as const])),
  );

  const searching = query !== '';
  const showingPins = !searching && view === 'pinned';

  const olderHome = useThreadSummary(
    CONVERSATION_THREAD_ID,
    hasConversation &&
      !searching &&
      !showingPins &&
      !rows.has(CONVERSATION_THREAD_ID) &&
      threads.hasNextPage,
  );

  if (
    hasConversation &&
    !searching &&
    !rows.has(CONVERSATION_THREAD_ID) &&
    olderHome.data !== undefined
  ) {
    rows.set(CONVERSATION_THREAD_ID, olderHome.data);
  }

  const ids = [...rows.keys()].filter((id) => hasConversation || id !== CONVERSATION_THREAD_ID);

  // Keep home first even when an older page contains the main conversation.
  const visible =
    !hasConversation || searching || threads.isPending
      ? ids
      : [CONVERSATION_THREAD_ID, ...ids.filter((id) => id !== CONVERSATION_THREAD_ID)];

  return (
    <main
      className={cx(
        pageStyles.page,
        css({ height: 'full', '@media (max-height: 35rem)': { height: 'auto' } }),
      )}
    >
      <div className={header}>
        <h1 className={pageStyles.heading}>Threads</h1>
        <NewThreadLink />
      </div>
      <div
        className={css({
          display: 'flex',
          alignItems: 'center',
          gap: '2',
          flexWrap: 'wrap',
          _phone: { '& a': { fontSize: 'sm', paddingInline: '2', gap: '1' } },
        })}
      >
        <Link className={pageStyles.sectionLink} to="/thread-settings">
          Thread settings
        </Link>
        {hasSchedules ? (
          <Link className={pageStyles.sectionLink} to={SCHEDULED_THREADS_PATH}>
            Scheduled threads
          </Link>
        ) : null}
      </div>
      <div className={tools}>
        <ThreadSearch
          label="Thread subject"
          placeholder="Search all titles"
          submitLabel="Find threads"
          onSearch={setQuery}
        />
        {searching ? (
          <p
            role="status"
            className={css({ textStyle: 'menuGroup', truncate: true, maxWidth: 'full' })}
          >
            {threads.isPlaceholderData ? 'Searching…' : `Results for “${query}”`}
          </p>
        ) : (
          <div
            className={css({
              display: 'flex',
              alignItems: 'center',
              gap: '3',
              justifyContent: 'space-between',
            })}
          >
            <SegmentedControl
              label="Show threads"
              options={views}
              value={view}
              onChange={setView}
            />
            <span className={pageStyles.muted}>
              {showingPins ? 'In this browser' : 'Latest first'}
            </span>
          </div>
        )}
      </div>
      <div
        key={view}
        aria-busy={threads.isPlaceholderData}
        className={css({
          minHeight: '8rem',
          overflowY: 'auto',
          scrollbarWidth: 'thin',
          '& > p': { paddingBlock: '3' },
        })}
      >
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
        {!showingPins && threads.isSuccess && !threads.isPlaceholderData && visible.length === 0 ? (
          <p>No threads found.</p>
        ) : null}
        {pins.error === null ? null : <p role="alert">{pins.error}</p>}
        {showingPins && pins.ids.length === 0 ? (
          <p className={pageStyles.muted}>
            No pinned threads yet. Choose All and pin a thread to keep it here.
          </p>
        ) : null}
        {showingPins && !threads.isPending && pins.ids.length > 0 ? (
          <ThreadRows label="Pinned threads" rows={rows} pins={pins} names={names} />
        ) : null}
        {showingPins ? null : (
          <ThreadRows label="Threads" rows={rows} pins={pins} names={names} ids={visible} />
        )}
        {!showingPins && threads.hasNextPage ? (
          <Pressable
            kind="plain"
            label="Show more threads"
            size="medium"
            disabled={threads.isFetchingNextPage || threads.isPlaceholderData}
            type="button"
            onClick={() => {
              void threads.fetchNextPage();
            }}
          />
        ) : null}
      </div>
    </main>
  );
}
