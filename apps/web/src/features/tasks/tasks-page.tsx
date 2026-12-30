import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { css, cx } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { pickPause } from '../../system/shell/pick-pause.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import { useHoldState } from '../../system/timeline/use-hold-state.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatTaskState } from './format-task-state.ts';
import { LoadFailure } from './load-failure.tsx';
import { OtherWorkSection } from './other-work-section.tsx';
import { TaskRow } from './task-row.tsx';
import type { OpenState, Task } from './types.ts';
import { WakeLimitSetting } from './wake-limit-setting.tsx';

const picked = css({ '&[aria-pressed=true]': { fontWeight: 'bold' } });

const FILTERS: readonly { readonly state: OpenState | undefined; readonly label: string }[] = [
  { state: undefined, label: 'All' },
  { state: 'running', label: 'At work' },
  { state: 'waiting', label: 'Waiting' },
  { state: 'paused', label: 'Paused' },
];

export interface TasksPageProps {
  // the state that the address picks, or undefined for every open task
  readonly state: OpenState | undefined;
  readonly onState: (state: OpenState | undefined) => void;
}

// The conversation and the tasks that have not ended: first those at work, then the work beside them,
// then the tasks that wait or are held. The shell draws the button that pauses all of nixie above every
// page, so this one opens with it.
export function TasksPage(props: TasksPageProps): ReactNode {
  const nixie = useNixieClient();
  const hasThreads = useWebModules().some((module) => module.name === 'threads');
  const shown = props.state;
  const listed = useQuery(buildOperationQuery(nixie, 'tasks.list', { include: 'open' }));
  const open = listed.data?.tasks ?? [];
  const tasks = shown === undefined ? open : open.filter((task) => task.state === shown);

  // Other work has states of its own, so a picked state of tasks leaves it out.
  const otherWork = shown === undefined ? (listed.data?.otherWork ?? []) : [];

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Tasks</h1>
      <div className={pageStyles.actions}>
        <Link className={pageStyles.link} to="/tasks/ended">
          Past runs
        </Link>
      </div>
      <div aria-label="Show" className={pageStyles.actions} role="group">
        {FILTERS.map((filter) => (
          <button
            aria-pressed={shown === filter.state}
            className={cx(pageStyles.button, picked)}
            key={filter.label}
            onClick={() => {
              props.onState(filter.state);
            }}
            type="button"
          >
            {filter.label}
          </button>
        ))}
      </div>
      <ConversationRow />
      {listed.isPending ? <p className={pageStyles.muted}>Loading the tasks…</p> : null}
      {listed.isError ? (
        <LoadFailure
          error={listed.error}
          onRetry={() => {
            void listed.refetch();
          }}
          sentence="The list of tasks did not load."
        />
      ) : null}
      {listed.isSuccess && tasks.length === 0 ? (
        <p className={pageStyles.muted}>
          {open.length === 0 ? 'No task is open.' : 'No open task is in this state.'}
        </p>
      ) : null}
      <TaskSection tasks={tasks.filter((task) => task.state === 'running')} title="At work" />
      {otherWork.map((work) => (
        <OtherWorkSection key={work.label} work={work} />
      ))}
      <TaskSection
        tasks={tasks.filter((task) => task.state !== 'running')}
        title="Waiting or held"
      />
      {hasThreads ? null : <WakeLimitSetting />}
    </main>
  );
}

function ConversationRow(): ReactNode {
  const nixie = useNixieClient();
  const hold = useHoldState();
  const status = useQuery(buildOperationQuery(nixie, 'kernel.status', {}));
  const restored = pickPause(status.data?.holds ?? [])?.by === 'a restore';

  // An open turn always comes back, even when the window excludes every finished turn.
  const turns = useQuery(
    buildOperationQuery(nixie, 'agent.turns', {
      threadID: CONVERSATION_THREAD_ID,
      sinceMs: Number.MAX_SAFE_INTEGER,
    }),
  );

  const working = turns.data?.some((turn) => turn.endedAtMs === null);
  const active = working === true ? 'running' : 'waiting';
  const shown = restored ? 'paused-by-nixie' : hold;

  const state = match(shown)
    .with(null, () => null)
    .with('paused-by-nixie', () => 'paused by nixie')
    .with('paused', () => (working === true ? 'pause requested' : 'paused'))
    .with('stopped', () => 'stopped')
    .with('none', () => (working === undefined ? null : formatTaskState(active)))
    .exhaustive();

  return (
    <ul className={pageStyles.list}>
      <li aria-label="The conversation" className={pageStyles.row}>
        <Link className={pageStyles.link} to="/">
          The conversation
        </Link>
        {state === null ? null : <span className={pageStyles.muted}>{state}</span>}
      </li>
    </ul>
  );
}

interface TaskSectionProps {
  readonly title: string;
  readonly tasks: readonly Task[];
}

function TaskSection(props: TaskSectionProps): ReactNode {
  if (props.tasks.length === 0) {
    return null;
  }

  return (
    <section aria-label={props.title}>
      <h2 className={pageStyles.subheading}>{props.title}</h2>
      <ul className={pageStyles.list}>
        {props.tasks.map((task) => (
          <TaskRow key={task.taskID} task={task} />
        ))}
      </ul>
    </section>
  );
}
