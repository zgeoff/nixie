import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../../styled-system/css';
import { useListSearch } from '../../../system/act/use-list-search.ts';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import { SearchForm } from '../../../system/design/search-field/search-form.tsx';
import { describeRequestError } from '../../../system/errors/describe-request-error.ts';
import { useWebModules } from '../../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import { SCHEDULED_THREADS_MODULE, SCHEDULED_THREADS_PATH } from '../schedule/constants.ts';
import { NewThreadLink } from './new-thread-link.tsx';
import { ThreadRows } from './thread-rows.tsx';
import { useThreadAgents } from './use-thread-agents.ts';
import { useThreadList } from './use-thread-list.ts';
import { useThreadPins } from './use-thread-pins.ts';
import { useThreadSummary } from './use-thread-summary.ts';

const sidebar = css({
  display: 'flex',
  flexDirection: 'column',
  minWidth: '0',
  minHeight: '0',
  flex: '1',
  gap: '3',
  overflowWrap: 'anywhere',
});

const title = css({
  color: 'text.muted',
  textStyle: 'menuGroup',
  paddingInline: '3',
  marginTop: '3',
  '&:first-child': { marginTop: '0' },
  marginBottom: '2',
  lineClamp: '2',
});

const toolbar = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  padding: '6px',
  '& form > div': { paddingInline: '3', gap: '2' },
});

const link = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  borderRadius: 'xl',
  color: 'text',
  paddingInline: '3',
  paddingBlock: '2',
  minHeight: '11',
  minWidth: '0',
  flexShrink: '0',
  textStyle: 'listWords',
  _currentPage: { textStyle: 'menuPlace', backgroundColor: 'bg.slip' },
  _hover: { backgroundColor: 'bg.slip' },
});

const scroll = css({ flex: '1', overflowY: 'auto', minHeight: '12', scrollbarWidth: 'thin' });
const footer = css({ borderTopWidth: '1px', borderColor: 'border', paddingTop: '2' });
const subject = css({ truncate: true });

export function ThreadSidebar(): ReactNode {
  const modules = useWebModules();
  const hasConversation = modules.some((module) => module.name === 'conversation');
  const hasSchedules = modules.some((module) => module.name === SCHEDULED_THREADS_MODULE);
  const agents = useThreadAgents().agents;
  const search = useListSearch();
  const query = search.query;
  const list = useThreadList(query, 'recent');
  const threads = list.threads;
  const rows = list.rows;
  const pins = useThreadPins();
  const searching = query !== '';
  const recentHome = rows.get(CONVERSATION_THREAD_ID);
  const heading = searching ? `Results for “${query}”` : 'Recent';

  const olderHome = useThreadSummary(
    CONVERSATION_THREAD_ID,
    hasConversation && recentHome === undefined && (searching || threads.hasNextPage),
  );

  const home = recentHome ?? olderHome.data;

  const member = home?.participants.find(
    (participant) => participant.inboxID === CONVERSATION_THREAD_ID,
  );

  const participant = agents?.find((agent) => agent.agentID === member?.agentID);
  const homeName = home?.hasCustomTitle ? home.subject : (participant?.name ?? 'Main conversation');

  const pinned = new Set(pins.ids);

  const visible = [...rows.keys()].filter((id) =>
    id === CONVERSATION_THREAD_ID ? searching && hasConversation : searching || !pinned.has(id),
  );

  return (
    <div className={sidebar}>
      <div className={toolbar}>
        <SearchForm
          label="Find a thread"
          placeholder="Search"
          submitLabel="Search threads"
          {...search.field}
        />
        <NewThreadLink compact />
      </div>
      {pins.error === null ? null : <p role="alert">{pins.error}</p>}
      {hasConversation && (!searching || !rows.has(CONVERSATION_THREAD_ID)) ? (
        <Link className={link} to="/" activeOptions={{ exact: true }}>
          <svg
            aria-hidden="true"
            width="19"
            height="19"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth="1.8"
            className={css({ flexShrink: '0', fill: 'bright.pink', color: 'text.onBright' })}
            strokeLinejoin="round"
          >
            <path d="M3 10l9-7 9 7v10h-6v-6H9v6H3z" />
          </svg>
          <span className={subject}>{homeName}</span>
        </Link>
      ) : null}
      <div className={scroll} aria-busy={threads.isPlaceholderData}>
        {!searching && pins.ids.length > 0 && !threads.isPending ? (
          <>
            <h2 className={title}>Pinned</h2>
            <ThreadRows label="Pinned" rows={rows} pins={pins} />
          </>
        ) : null}
        {threads.isPending ? <p role="status">Loading threads…</p> : null}
        {threads.isError ? (
          <p role="alert">
            {describeRequestError(threads.error)}{' '}
            <button
              className={pageStyles.link}
              type="button"
              onClick={() => void threads.refetch()}
            >
              Try again
            </button>
          </p>
        ) : null}
        {searching || visible.length > 0 ? (
          <h2 className={title}>{threads.isPlaceholderData ? 'Searching…' : heading}</h2>
        ) : null}
        {searching && threads.isSuccess && !threads.isPlaceholderData && visible.length === 0 ? (
          <p>No threads found.</p>
        ) : null}
        <ThreadRows
          label={searching ? 'Search results' : 'Recent'}
          rows={rows}
          pins={pins}
          ids={visible}
        />
        {threads.hasNextPage ? (
          <Pressable
            type="button"
            kind="plain"
            size="small"
            disabled={threads.isFetchingNextPage || threads.isPlaceholderData}
            label={searching ? 'Show more results' : 'Show more threads'}
            onClick={() => void threads.fetchNextPage()}
          />
        ) : null}
      </div>
      <div className={footer}>
        <Link className={link} to="/threads" activeOptions={{ exact: true }}>
          All threads
        </Link>
        {hasSchedules ? (
          <Link className={link} to={SCHEDULED_THREADS_PATH} aria-label="View scheduled threads">
            Scheduled threads
          </Link>
        ) : null}
      </div>
    </div>
  );
}
