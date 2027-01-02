import {
  Empty,
  Inline,
  Loading,
  Note,
  Page,
  PageHeader,
  SearchForm,
  SearchToolbar,
  SegmentedControl,
} from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ReadProblem } from '../../../system/act/read-problem.tsx';
import { useListSearch } from '../../../system/act/use-list-search.ts';
import { PressLink } from '../../../system/links/press-link.ts';
import { useWebModules } from '../../../system/modules/use-web-modules.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import { SCHEDULED_THREADS_MODULE, SCHEDULED_THREADS_PATH } from '../schedule/constants.ts';
import type { ThreadID } from '../types.ts';
import { HomeTitleProblem } from './home-title-problem.tsx';
import { MoreThreads } from './more-threads.tsx';
import { NewThreadLink } from './new-thread-link.tsx';
import { ThreadRows } from './thread-rows.tsx';
import type { ThreadRead } from './types.ts';
import { useThreadAgents } from './use-thread-agents.ts';
import { useThreadList } from './use-thread-list.ts';
import { useThreadPins } from './use-thread-pins.ts';
import { useThreadSummary } from './use-thread-summary.ts';

const views = [
  { label: 'All', value: 'all' },
  { label: 'Pinned', value: 'pinned' },
] as const;

export function ThreadsPage(): ReactNode {
  const [view, setView] = useState<'all' | 'pinned'>('all');
  const search = useListSearch();
  const query = search.query;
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
  const found = list.isEarlier ? 'Earlier threads' : `Results for “${query}”`;
  const status = threads.isPlaceholderData ? 'Searching…' : found;

  const readsOlderHome =
    hasConversation &&
    !searching &&
    !showingPins &&
    !rows.has(CONVERSATION_THREAD_ID) &&
    threads.hasNextPage;

  const olderHome = useThreadSummary(CONVERSATION_THREAD_ID, readsOlderHome);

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
    <Page>
      <PageHeader actions={<NewThreadLink />} title="Threads" />
      <Inline>
        <PressLink arrow kind="plain" label="Thread settings" size="small" to="/thread-settings" />
        {hasSchedules ? (
          <PressLink
            arrow
            kind="plain"
            label="Scheduled threads"
            size="small"
            to={SCHEDULED_THREADS_PATH}
          />
        ) : null}
      </Inline>
      <SearchToolbar
        isSticky
        search={
          <SearchForm
            label="Thread subject"
            placeholder="Search all titles"
            submitLabel="Find threads"
            {...search.field}
          />
        }
        status={searching ? status : undefined}
      >
        <SegmentedControl label="Show threads" onChange={setView} options={views} value={view} />
        <Note>{view === 'pinned' ? 'In this browser' : 'Latest first'}</Note>
      </SearchToolbar>
      {threads.isFetchNextPageError ? null : (
        <ReadProblem read={threads}>The threads did not load.</ReadProblem>
      )}
      {threads.isPending ? <Loading>Loading threads…</Loading> : null}
      {pins.error === null ? null : <p role="alert">{pins.error}</p>}
      <div aria-busy={threads.isPlaceholderData}>
        {!showingPins &&
        threads.data !== undefined &&
        !threads.isPlaceholderData &&
        visible.length === 0 ? (
          <Empty isSearch>No threads found.</Empty>
        ) : null}
        {showingPins && pins.ids.length === 0 ? (
          <Empty title="No pinned threads">Pin a thread in All to keep it here.</Empty>
        ) : null}
        {showingPins && !threads.isPending && pins.ids.length > 0 ? (
          <ThreadRows label="Pinned threads" names={names} pins={pins} rows={rows} />
        ) : null}
        {showingPins ? null : (
          <ThreadRows
            homeProblem={
              readsOlderHome && olderHome.isError && <HomeTitleProblem read={olderHome} />
            }
            ids={visible}
            label="Threads"
            names={names}
            pins={pins}
            rows={rows}
          />
        )}
      </div>
      {showingPins ? null : <MoreThreads label="Show more threads" threads={threads} />}
    </Page>
  );
}
