import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../../styled-system/css';
import { describeRequestError } from '../../../system/errors/describe-request-error.ts';
import { useWebModules } from '../../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import { SCHEDULED_THREADS_MODULE, SCHEDULED_THREADS_PATH } from '../schedule/constants.ts';
import type { ThreadID } from '../types.ts';
import { buildThreadPath } from './build-thread-path.ts';
import { NewThreadLink } from './new-thread-link.tsx';
import { ThreadPin } from './thread-pin.tsx';
import { ThreadSearch } from './thread-search.tsx';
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
  marginTop: '5',
  marginBottom: '2',
});

const toolbar = css({ display: 'flex', alignItems: 'center', gap: '2', padding: '6px' });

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
  flex: '1',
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
  const original = useThreadAgents().agents?.find((agent) => agent.isOriginal);
  const [query, setQuery] = useState('');
  const list = useThreadList(query, 'recent');
  const threads = list.threads;
  const rows = list.rows;
  const pins = useThreadPins();
  const searching = query !== '';
  const recentHome = rows.get(CONVERSATION_THREAD_ID);

  const olderHome = useThreadSummary(
    CONVERSATION_THREAD_ID,
    hasConversation && !searching && recentHome === undefined && threads.hasNextPage,
  );

  const home = recentHome ?? olderHome.data;
  const homeName = home?.hasCustomTitle ? home.subject : (original?.name ?? 'Main conversation');

  const visible = [...rows.values()].filter((row) =>
    row.threadID === CONVERSATION_THREAD_ID
      ? searching && hasConversation
      : searching || !pins.ids.includes(row.threadID),
  );

  return (
    <div className={sidebar}>
      <div className={toolbar}>
        <ThreadSearch
          label="Find a thread"
          placeholder="Search"
          submitLabel="Search threads"
          onSearch={setQuery}
        />
        <NewThreadLink compact />
      </div>
      {pins.error === null ? null : <p role="alert">{pins.error}</p>}
      <div className={scroll}>
        {hasConversation && !searching ? (
          <Link className={link} to="/" activeOptions={{ exact: true }}>
            <svg
              aria-hidden="true"
              width="19"
              height="19"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="1.8"
              fill="none"
              strokeLinejoin="round"
            >
              <path d="M3 10l9-7 9 7v10h-6v-6H9v6H3z" />
            </svg>
            <span className={subject}>{homeName}</span>
          </Link>
        ) : null}
        {!searching && pins.ids.length > 0 && !threads.isPending ? (
          <>
            <h2 className={title}>Pinned</h2>
            <ul aria-label="Pinned" className={pageStyles.list}>
              {pins.ids.map((id) => {
                const row = rows.get(id);

                return row === undefined ? (
                  <OlderPin key={id} threadID={id} onChange={pins.updatePin} />
                ) : (
                  <SidebarThread
                    key={id}
                    threadID={id}
                    label={row.subject}
                    isPinned
                    onChange={pins.updatePin}
                  />
                );
              })}
            </ul>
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
          <h2 className={title}>{searching ? 'Search results' : 'Recent'}</h2>
        ) : null}
        {searching && threads.isSuccess && visible.length === 0 ? <p>No threads found.</p> : null}
        <ul className={pageStyles.list} aria-label={searching ? 'Search results' : 'Recent'}>
          {visible.map((row) => (
            <SidebarThread
              key={row.threadID}
              threadID={row.threadID}
              label={row.subject}
              isPinned={pins.ids.includes(row.threadID)}
              onChange={pins.updatePin}
            />
          ))}
        </ul>
        {searching && threads.hasNextPage ? (
          <button
            type="button"
            className={pageStyles.button}
            disabled={threads.isFetchingNextPage}
            onClick={() => void threads.fetchNextPage()}
          >
            Show more results
          </button>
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

interface OlderPinProps {
  readonly threadID: ThreadID;
  readonly onChange: (threadID: ThreadID, isPinned: boolean) => void;
}

function OlderPin(props: OlderPinProps): ReactNode {
  const pin = useThreadSummary(props.threadID);
  const name = pin.data?.subject ?? (pin.isError ? 'Unavailable thread' : 'Loading…');

  return <SidebarThread {...props} isPinned label={name} />;
}

interface SidebarThreadProps extends OlderPinProps {
  readonly label: string;
  readonly isPinned: boolean;
}

const item = css({
  display: 'flex',
  alignItems: 'center',
  minWidth: '0',
  borderRadius: 'xl',
  _hover: { backgroundColor: 'surface' },
  '&:has(a[aria-current=page])': { backgroundColor: 'slip' },
  '@media (hover: hover)': {
    '&:not(:hover):not(:focus-within) button[aria-pressed=false]': { opacity: '0' },
  },
});

function SidebarThread(props: SidebarThreadProps): ReactNode {
  const threadID = props.threadID;
  const name = props.label;

  return (
    <li className={item}>
      <Link className={link} to={buildThreadPath(threadID)} title={name}>
        <span className={subject}>{name}</span>
      </Link>
      {threadID === CONVERSATION_THREAD_ID ? null : (
        <ThreadPin
          threadID={threadID}
          subject={name}
          isPinned={props.isPinned}
          onChange={props.onChange}
        />
      )}
    </li>
  );
}
