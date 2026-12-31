import type { OutputOf } from '@heynixie/contract';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { use } from 'react';
import { css } from '../../../styled-system/css';
import { useLiveUnavailable } from '../../../system/live/use-live-unavailable.ts';
import type { ThreadAgent } from '../../../system/modules/types.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import type { InboxID } from '../../../system/types.ts';
import { LiveTurnsContext } from '../live-turns-context.ts';
import { buildThreadPath } from './build-thread-path.ts';
import { useThreadAgents } from './use-thread-agents.ts';
import { useThreadList } from './use-thread-list.ts';
import { useThreadSummary } from './use-thread-summary.ts';

export function WorkingThreads(): ReactNode {
  const turns = use(LiveTurnsContext);
  const unavailable = useLiveUnavailable();
  const recent = useThreadList('', 'recent');
  const names = useThreadAgents().agents ?? [];

  if (unavailable) {
    return <p className={pageStyles.muted}>Waiting for live updates…</p>;
  }

  if (turns.size === 0) {
    return <p className={pageStyles.muted}>No active turns.</p>;
  }

  const subjects = new Map(
    [...recent.rows.values()].flatMap((thread) =>
      thread.participants.map((member) => [member.inboxID, thread] as const),
    ),
  );

  return (
    <section>
      <h3>Working on</h3>
      {[...turns].map(([id, turn]) => (
        <WorkingLine
          key={id}
          id={id}
          waiting={turn.retryWait !== null}
          line={turn.workingLine}
          agents={names}
          isLoading={recent.threads.isPending}
          subject={subjects.get(id)}
        />
      ))}
    </section>
  );
}

interface WorkingLineProps {
  readonly id: InboxID;
  readonly waiting: boolean;
  readonly line: string | null | undefined;
  readonly agents: readonly ThreadAgent[];
  readonly isLoading: boolean;
  readonly subject: OutputOf<'conversation.read-thread'>['thread'] | undefined;
}

function WorkingLine(props: WorkingLineProps): ReactNode {
  const home = props.id === CONVERSATION_THREAD_ID;

  const older = useThreadSummary(
    props.id,
    !home && !props.isLoading && props.subject === undefined,
  );

  const thread = props.subject ?? older.data;
  const member = thread?.participants.find((item) => item.inboxID === props.id);

  const agent = props.agents.find((item) =>
    home ? item.isOriginal : item.agentID === member?.agentID,
  );

  const path = thread === undefined ? '/threads' : buildThreadPath(thread.threadID);

  return (
    <Link
      className={css({ display: 'block', paddingBlock: '2', _hover: { color: 'link' } })}
      to={home ? '/' : path}
    >
      <span>{home ? 'Conversation' : (thread?.subject ?? 'Other thread')}</span>
      <div className={pageStyles.muted}>
        {agent?.name === undefined || agent.name === null || agent.name === ''
          ? null
          : `${agent.name} · `}
        {props.waiting ? 'Waiting for the model' : (props.line ?? 'Working…')}
      </div>
    </Link>
  );
}
