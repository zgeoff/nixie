import type { OutputOf } from '@heynixie/contract';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { formatActor } from '../../system/actors/format-actor.ts';
import { useActors } from '../../system/actors/use-actors.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { DAMAGED_MAY_LEAVE_QUOTES_TEXT } from '../../system/forget/constants.ts';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { TASK_SUBJECT_TYPE } from './constants.ts';
import { isStoppable } from './format-task-state.ts';
import { LoadFailure } from './load-failure.tsx';
import { OtherTaskLink } from './other-task-link.tsx';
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
  const nixie = useNixieClient();
  const [forgotten, setForgotten] = useState<{ readonly mayLeaveQuotes: boolean } | null>(null);

  const task = useQuery({
    ...buildOperationQuery(nixie, 'tasks.read', { taskID: props.taskID }),
    enabled: forgotten === null,
  });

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
      {task.isError ? (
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
          task={task.data}
        />
      )}
    </main>
  );
}

interface TaskViewProps {
  readonly task: WholeTask;
  readonly askedThreadID: string | null;
  readonly onForgotten: (mayLeaveQuotes: boolean) => void;
}

const words = css({ whiteSpace: 'pre-wrap' });

function TaskView(props: TaskViewProps): ReactNode {
  const task = props.task;
  const nixie = useNixieClient();
  const [open, setOpen] = useState<'change' | 'forget' | null>(null);
  const [offered, setOffered] = useState<OfferedRules | null>(null);
  const runs = useQuery(buildOperationQuery(nixie, 'tasks.runs', { taskID: task.taskID }));
  const isOpen = isStoppable(task.state);
  const pastThreadID = pickPastThread(task, props.askedThreadID);
  const threadID = pastThreadID ?? task.threadID;

  // A pause of all of nixie holds a task whose turn stays open, once the request that is out ends.
  const isWorking = task.isAsking || (task.state === 'running' && !task.isPausedByNixie);

  return (
    <>
      <h1 className={pageStyles.heading}>{task.name ?? 'A forgotten task'}</h1>
      {pastThreadID === null ? null : <PastStart taskID={task.taskID} threadID={pastThreadID} />}
      <TaskFacts isSplit={true} task={task} />
      {task.state === 'stopped' ? <StoppedBy taskID={task.taskID} /> : null}
      <TaskControls shownBy="tasks.read" task={task} threadID={task.threadID} />
      <p className={words}>{task.brief ?? 'Its brief is forgotten.'}</p>
      <TaskGiven task={task} />
      {task.report === null ? null : (
        <section aria-label="Its last report">
          <h2 className={pageStyles.subheading}>Its last report</h2>
          <p className={words}>{formatOutsideText(task.report)}</p>
        </section>
      )}
      {offered === null ? null : <RuleOffer rules={offered} />}
      {open === null ? (
        <div className={pageStyles.actions}>
          {isOpen ? (
            <button
              className={pageStyles.button}
              onClick={() => {
                setOpen('change');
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
                setOpen('forget');
              }}
              type="button"
            >
              Forget
            </button>
          )}
        </div>
      ) : null}
      {open === 'change' ? (
        <TaskChangeForm
          onChanged={setOffered}
          onClosed={() => {
            setOpen(null);
          }}
          task={task}
        />
      ) : null}
      {open === 'forget' ? (
        <ForgetConfirmation
          label="Forget this task"
          onClosed={() => {
            setOpen(null);
          }}
          onForgotten={props.onForgotten}
          question="Forget this task for good?"
          shownBy="tasks.read"
          subject={{ type: TASK_SUBJECT_TYPE, id: task.taskID }}
        />
      ) : null}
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
      {isOpen ? (
        <TaskMessageBox taskID={task.taskID} />
      ) : (
        <p className={pageStyles.muted}>This task has ended, so it takes no more messages.</p>
      )}
    </>
  );
}

function StoppedBy(props: Pick<TaskPageProps, 'taskID'>): ReactNode {
  const nixie = useNixieClient();
  const actors = useActors();
  const taskID = props.taskID;
  const notices = useQuery(buildOperationQuery(nixie, 'tasks.notices', { limit: 100 }));

  const undone = notices.data?.notices.some(
    (notice) => notice.taskID === taskID && notice.kind === 'scheduled' && notice.undo === 'undone',
  );

  const activity = useQuery({
    queryKey: [...buildOperationKey('kernel.activity'), 'tasks.stop', taskID],
    enabled: !undone,
    queryFn: async (context) => {
      let beforeSeq: number | null = null;

      do {
        context.signal.throwIfAborted();

        const page: OutputOf<'kernel.activity'> = await runRead(nixie, 'kernel.activity', {
          about: { type: TASK_SUBJECT_TYPE, id: taskID },
          newestFirst: true,
          ...(beforeSeq === null ? {} : { beforeSeq }),
        });

        const stop = page.records.find(
          (action) =>
            action.operation === 'tasks.stop' &&
            action.result === 'done' &&
            action.reads.some((read) => read.type === TASK_SUBJECT_TYPE && read.id === taskID),
        );

        if (stop !== undefined) {
          return stop;
        }

        beforeSeq = page.hasMore ? page.nextBeforeSeq : null;
      } while (beforeSeq !== null);

      return null;
    },
  });

  if (undone) {
    return <p className={pageStyles.muted}>You undid the schedule.</p>;
  }

  const stop = activity.data;

  const sender = stop?.cause.find(
    (subject) => subject.type === TASK_SUBJECT_TYPE && subject.id !== taskID,
  );

  if (sender !== undefined) {
    return (
      <p className={pageStyles.muted}>
        Stopped by <OtherTaskLink taskID={sender.id} place={null} />
      </p>
    );
  }

  if (stop === undefined || stop === null || !actors.isLoaded) {
    return null;
  }

  const actor = formatActor(stop.actorID, actors.youID, actors.labels);

  return (
    <p className={pageStyles.muted}>
      {stop.actorID === actors.youID ? 'You stopped this task' : `Stopped by ${actor}`}
    </p>
  );
}
