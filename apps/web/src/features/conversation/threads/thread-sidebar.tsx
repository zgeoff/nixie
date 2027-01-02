import { Empty, ListHeading, Loading, SearchForm } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useRef } from 'react';
import { ReadProblem } from '../../../system/act/read-problem.tsx';
import { useListSearch } from '../../../system/act/use-list-search.ts';
import { useWebModules } from '../../../system/modules/use-web-modules.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import { useKeptFocus } from '../../../system/utils/use-kept-focus.ts';
import { SCHEDULED_THREADS_MODULE, SCHEDULED_THREADS_PATH } from '../schedule/constants.ts';
import { HomeTitleProblem } from './home-title-problem.tsx';
import { MoreThreads } from './more-threads.tsx';
import { NewThreadLink } from './new-thread-link.tsx';
import { sidebarLinkStyles } from './sidebar-link-styles.ts';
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

const toolbar = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  padding: '6px',
  '& form > div': { paddingInline: '3', gap: '2' },
});

const scroll = css({
  flex: '1',
  minHeight: '12',
  overflowY: 'auto',
  scrollbarWidth: 'thin',
  '& :is(h2, [role=status], [role=alert])': { paddingBlock: '2', paddingInline: '3' },
});

const footer = css({ borderTopWidth: '1px', borderColor: 'border', paddingTop: '2' });
const subject = css({ truncate: true });
const problem = css({ paddingInline: '3' });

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
  const label = list.isEarlier ? 'Earlier threads' : 'Search results';
  const found = list.isEarlier ? 'Earlier threads' : `Results for “${query}”`;
  const heading = searching ? found : 'Recent';

  const readsOlderHome =
    hasConversation && recentHome === undefined && (searching || threads.hasNextPage);

  const olderHome = useThreadSummary(CONVERSATION_THREAD_ID, readsOlderHome);
  const home = recentHome ?? olderHome.data;

  const member = home?.participants.find(
    (participant) => participant.inboxID === CONVERSATION_THREAD_ID,
  );

  const participant = agents?.find((agent) => agent.agentID === member?.agentID);
  const homeName = home?.hasCustomTitle ? home.subject : (participant?.name ?? 'Main conversation');

  const pinned = new Set(pins.ids);

  const area = useRef<HTMLDivElement>(null);

  useKeptFocus(area);

  const visible = [...rows.keys()].filter((id) =>
    id === CONVERSATION_THREAD_ID ? searching && hasConversation : searching || !pinned.has(id),
  );

  return (
    <div className={sidebar} ref={area}>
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
        <Link
          className={sidebarLinkStyles}
          to="/"
          activeOptions={{ exact: true, includeSearch: false }}
        >
          <svg
            aria-hidden="true"
            width="19"
            height="19"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            className={css({ flexShrink: '0' })}
            strokeLinejoin="round"
          >
            <path d="M3 10l9-7 9 7v10h-6v-6H9v6H3z" />
          </svg>
          <span className={subject}>{homeName}</span>
        </Link>
      ) : null}
      {readsOlderHome && olderHome.isError ? (
        <div className={problem}>
          <HomeTitleProblem read={olderHome} />
        </div>
      ) : null}
      <div className={scroll} aria-busy={threads.isPlaceholderData}>
        {!searching && pins.ids.length > 0 && !threads.isPending ? (
          <>
            <ListHeading size="label" title="Pinned" />
            <ThreadRows label="Pinned" rows={rows} pins={pins} />
          </>
        ) : null}
        {threads.isPending ? <Loading>Loading threads…</Loading> : null}
        {threads.isFetchNextPageError ? null : (
          <ReadProblem read={threads}>The threads did not load.</ReadProblem>
        )}
        {searching || visible.length > 0 ? (
          <ListHeading size="label" title={threads.isPlaceholderData ? 'Searching…' : heading} />
        ) : null}
        {searching &&
        threads.data !== undefined &&
        !threads.isPlaceholderData &&
        visible.length === 0 ? (
          <Empty isSearch>No threads found.</Empty>
        ) : null}
        <ThreadRows label={searching ? label : 'Recent'} rows={rows} pins={pins} ids={visible} />
        <MoreThreads
          label={searching ? 'Show more results' : 'Show more threads'}
          threads={threads}
        />
      </div>
      <div className={footer}>
        <Link
          activeOptions={{ exact: true, includeSearch: false }}
          className={sidebarLinkStyles}
          to="/threads"
        >
          All threads
        </Link>
        {hasSchedules ? (
          <Link
            className={sidebarLinkStyles}
            to={SCHEDULED_THREADS_PATH}
            aria-label="View scheduled threads"
          >
            Scheduled threads
          </Link>
        ) : null}
      </div>
    </div>
  );
}
