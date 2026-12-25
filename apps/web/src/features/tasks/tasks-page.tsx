import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css, cx } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { LimitSettings } from './limit-settings.tsx';
import { TaskRow } from './task-row.tsx';
import type { Task } from './types.ts';

const picked = css({ '&[aria-pressed=true]': { fontWeight: 'bold' } });

type ShownState = 'all' | 'running' | 'waiting' | 'paused' | 'limited';

const FILTERS: readonly { readonly state: ShownState; readonly label: string }[] = [
  { state: 'all', label: 'All' },
  { state: 'running', label: 'At work' },
  { state: 'waiting', label: 'Waiting' },
  { state: 'paused', label: 'Paused' },
  { state: 'limited', label: 'At a limit' },
];

// The conversation and the tasks that have not ended: first those at work, then those that wait or are
// held.
export function TasksPage(): ReactNode {
  const nixie = useNixieClient();
  const [shown, setShown] = useState<ShownState>('all');
  const listed = useQuery(buildOperationQuery(nixie, 'tasks.list', { include: 'open' }));
  const open = listed.data?.tasks ?? [];
  const tasks = shown === 'all' ? open : open.filter((task) => task.state === shown);

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Tasks</h1>
      <div className={pageStyles.actions}>
        <Link className={pageStyles.link} to="/">
          The conversation
        </Link>
        <Link className={pageStyles.link} to="/tasks/ended">
          Past runs
        </Link>
      </div>
      <div aria-label="Show" className={pageStyles.actions} role="group">
        {FILTERS.map((filter) => (
          <button
            aria-pressed={shown === filter.state}
            className={cx(pageStyles.button, picked)}
            key={filter.state}
            onClick={() => {
              setShown(filter.state);
            }}
            type="button"
          >
            {filter.label}
          </button>
        ))}
      </div>
      {listed.isPending ? <p className={pageStyles.muted}>Loading the tasks…</p> : null}
      {listed.isError ? (
        <p role="alert">
          The tasks did not load. {describeCallError(listed.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void listed.refetch();
            }}
            type="button"
          >
            Load them again
          </button>
        </p>
      ) : null}
      {listed.isSuccess && tasks.length === 0 ? (
        <p className={pageStyles.muted}>
          {open.length === 0 ? 'No task is open.' : 'No open task is in this state.'}
        </p>
      ) : null}
      <TaskSection tasks={tasks.filter((task) => task.state === 'running')} title="At work" />
      <TaskSection
        tasks={tasks.filter((task) => task.state !== 'running')}
        title="Waiting or held"
      />
      <LimitSettings />
    </main>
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
