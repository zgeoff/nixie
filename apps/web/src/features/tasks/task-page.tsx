import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { useVisitRead } from '../../system/act/use-visit-read.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { DAMAGED_MAY_LEAVE_QUOTES_TEXT } from '../../system/forget/constants.ts';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { TASK_SUBJECT_TYPE } from './constants.ts';
import { isStoppable } from './format-task-state.ts';
import { LoadFailure } from './load-failure.tsx';
import { PassedList } from './passed-list.tsx';
import { PastStart } from './past-start.tsx';
import { pickPastThread } from './pick-past-thread.ts';
import { RuleOffer } from './rule-offer.tsx';
import { RunRow } from './run-row.tsx';
import { TaskChangeForm } from './task-change-form.tsx';
import { TaskControls } from './task-controls.tsx';
import { TaskFacts } from './task-facts.tsx';
import { TaskGiven } from './task-given.tsx';
import { TaskMessageBox } from './task-message-box.tsx';
import { TaskThread } from './task-thread.tsx';
import type { OfferedRules, WholeTask } from './types.ts';
import { UnreadList } from './unread-list.tsx';

export interface TaskPageProps {
  readonly taskID: string;

  // the thread that a link asks for, or null for the newest
  readonly threadID: string | null;
}

// One task: how it stands, what it was given, its runs and its thread, with everything you may do to it.
export function TaskPage(props: TaskPageProps): ReactNode {
  const [forgotten, setForgotten] = useState<{ readonly mayLeaveQuotes: boolean } | null>(null);

  const task = useVisitRead({
    operation: 'tasks.read',
    input: { taskID: props.taskID },
    isEnabled: forgotten === null,
  });

  const isGone = task.data === null;

  if (forgotten !== null) {
    return (
      <main className={pageStyles.page}>
        <p role="status">
          The task is forgotten.
          {forgotten.mayLeaveQuotes ? ` ${DAMAGED_MAY_LEAVE_QUOTES_TEXT}` : null}
        </p>
        <AfterForgetLines />
        <Link className={pageStyles.link} to="/tasks">
          Back to the tasks
        </Link>
      </main>
    );
  }

  return (
    <main className={pageStyles.page}>
      <Link className={pageStyles.link} to="/tasks">
        Tasks
      </Link>
      {task.isPending ? <p className={pageStyles.muted}>Loading the task…</p> : null}
      {isGone ? <p role="alert">No task has this ID. It may be forgotten.</p> : null}
      {task.isError && !isGone ? (
        <LoadFailure
          error={task.error}
          onRetry={() => {
            void task.refetch();
          }}
          sentence="The task did not load."
        />
      ) : null}
      {task.data === undefined ? null : (
        <TaskView
          askedThreadID={props.threadID}
          onForgotten={(mayLeaveQuotes) => {
            setForgotten({ mayLeaveQuotes });
          }}
          task={task.isError ? null : task.data}
          isReadFailed={task.isError && !isGone}
        />
      )}
    </main>
  );
}

interface TaskViewProps {
  readonly isReadFailed: boolean;

  // null once nixie doesn't know it, when only a form that you changed stays
  readonly task: WholeTask | null;
  readonly askedThreadID: string | null;
  readonly onForgotten: (mayLeaveQuotes: boolean) => void;
}

function TaskView(props: TaskViewProps): ReactNode {
  const task = props.task;
  const [isForgetOpen, setForgetOpen] = useState(false);

  // the task as it was when you opened the change form, or null while the form is closed
  const [changing, setChanging] = useState<WholeTask | null>(null);
  const [offered, setOffered] = useState<OfferedRules | null>(null);

  return (
    <>
      {task === null ? null : <TaskHead askedThreadID={props.askedThreadID} task={task} />}
      {offered === null || task === null || task.name === null ? null : (
        <RuleOffer rules={offered} />
      )}
      {task !== null && changing === null && !isForgetOpen ? (
        <div className={pageStyles.actions}>
          {isStoppable(task.state) ? (
            <button
              className={pageStyles.button}
              onClick={() => {
                setChanging(task);
              }}
              type="button"
            >
              Change
            </button>
          ) : null}
          {task.name === null ? null : (
            <button
              className={pageStyles.button}
              onClick={() => {
                setForgetOpen(true);
              }}
              type="button"
            >
              Forget
            </button>
          )}
        </div>
      ) : null}
      {changing === null ? null : (
        <TaskChangeForm
          base={changing}
          isReadFailed={props.isReadFailed}
          onChanged={setOffered}
          onClosed={() => {
            setChanging(null);
          }}
          task={task}
        />
      )}
      {isForgetOpen && task !== null ? (
        <ForgetConfirmation
          label="Forget this task"
          onClosed={() => {
            setForgetOpen(false);
          }}
          onForgotten={props.onForgotten}
          question="Forget this task for good?"
          shownBy="tasks.read"
          subject={{ type: TASK_SUBJECT_TYPE, id: task.taskID }}
        />
      ) : null}
      {task === null ? null : <TaskWork askedThreadID={props.askedThreadID} task={task} />}
    </>
  );
}

interface TaskPartProps {
  readonly task: WholeTask;
  readonly askedThreadID: string | null;
}

const words = css({ whiteSpace: 'pre-wrap' });

// How the task stands and what it was given.
function TaskHead(props: TaskPartProps): ReactNode {
  const task = props.task;
  const pastThreadID = pickPastThread(task, props.askedThreadID);

  return (
    <>
      <h1 className={pageStyles.heading}>{task.name ?? 'A forgotten task'}</h1>
      {pastThreadID === null ? null : <PastStart taskID={task.taskID} threadID={pastThreadID} />}
      <TaskFacts isSplit={true} task={task} />
      <TaskControls shownBy="tasks.read" task={task} threadID={task.threadID} />
      <p className={words}>{task.brief ?? 'Its brief is forgotten.'}</p>
      <TaskGiven task={task} />
      {task.report === null ? null : (
        <section aria-label="Its last report">
          <h2 className={pageStyles.subheading}>Its last report</h2>
          <p className={words}>{formatOutsideText(task.report)}</p>
        </section>
      )}
    </>
  );
}

// Its runs and its thread, with a box to write to it.
function TaskWork(props: TaskPartProps): ReactNode {
  const task = props.task;
  const nixie = useNixieClient();
  const runs = useQuery(buildOperationQuery(nixie, 'tasks.runs', { taskID: task.taskID }));
  const pastThreadID = pickPastThread(task, props.askedThreadID);
  const threadID = pastThreadID ?? task.threadID;

  // A pause of all of nixie holds a task whose turn stays open, once the request that is out ends.
  const isWorking = task.isAsking || (task.state === 'running' && !task.isPausedByNixie);

  return (
    <>
      {(runs.data?.runs ?? []).length === 0 ? null : (
        <section aria-label="Its runs">
          <h2 className={pageStyles.subheading}>Its runs</h2>
          <ul className={pageStyles.list}>
            {runs.data?.runs.map((run) => (
              <RunRow isNamed={false} key={run.runID} run={run} />
            ))}
          </ul>
        </section>
      )}
      {runs.isError ? (
        <LoadFailure
          error={runs.error}
          onRetry={() => {
            void runs.refetch();
          }}
          sentence="Its runs did not load."
        />
      ) : null}
      <PassedList passed={task.passed} />
      {threadID === null ? null : (
        <TaskThread
          isAtWork={isWorking && pastThreadID === null}
          key={threadID}
          taskID={task.taskID}
          threadID={threadID}
        />
      )}
      <UnreadList messages={task.unread} />
      {isStoppable(task.state) ? (
        <TaskMessageBox taskID={task.taskID} />
      ) : (
        <p className={pageStyles.muted}>This task has ended, so it takes no more messages.</p>
      )}
    </>
  );
}
