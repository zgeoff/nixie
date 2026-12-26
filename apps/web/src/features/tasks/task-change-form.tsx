import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import invariant from 'tiny-invariant';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { buildChangeInput } from './build-change-input.ts';
import type { TaskDraft } from './build-task-draft.ts';
import { buildTaskDraft } from './build-task-draft.ts';
import type { OfferedRules, WholeTask } from './types.ts';
import { useTaskRefresh } from './use-task-refresh.ts';

export interface TaskChangeFormProps {
  readonly isReadFailed: boolean;

  // the task as it was when you opened the form
  readonly base: WholeTask;

  // the task as it is now, or null once nixie doesn't know it
  readonly task: WholeTask | null;
  readonly onClosed: () => void;

  // told what the change asks you to allow, or null for nothing
  readonly onChanged: (rules: OfferedRules | null) => void;
}

const field = css({ display: 'flex', flexDirection: 'column', fontSize: 'sm', gap: '1' });

const box = css({
  backgroundColor: 'surface',
  borderColor: 'borderStrong',
  borderWidth: '1px',
  padding: '2',
  width: 'full',
});

type TextName = Exclude<keyof TaskDraft, 'report' | 'hasOwnNotes' | 'hasPersona' | 'hasMemory'>;

const TEXT_FIELDS: readonly {
  readonly name: TextName;
  readonly label: string;
  readonly rows: number;
}[] = [
  { name: 'brief', label: 'Brief', rows: 6 },
  { name: 'startsOn', label: 'The trigger that starts it, or empty for none', rows: 1 },
  { name: 'match', label: 'What the trigger matches, as JSON', rows: 4 },
  {
    name: 'actions',
    label: 'Tools and areas, one on each line. Empty gives everything, "nothing" gives none',
    rows: 3,
  },
  {
    name: 'places',
    label: 'Places it may send to, one on each line, such as address sam@shop.example',
    rows: 2,
  },
  { name: 'model', label: 'Model. Empty is the usual one', rows: 1 },
  { name: 'skills', label: 'Skills, one on each line. Empty gives none', rows: 2 },
  { name: 'accounts', label: 'Connected accounts, one on each line. Empty gives none', rows: 2 },
];

const TICKS = [
  { name: 'hasPersona', label: 'It reads the persona' },
  { name: 'hasMemory', label: 'It reads the pinned memory' },
  { name: 'hasOwnNotes', label: "It may write the assistant's own notes about itself" },
] as const;

const REPORTS = [
  { mode: 'wake', label: 'Start a conversation turn unless the starting task was forgotten' },
  { mode: 'next-turn', label: 'Wait for the next turn' },
  { mode: 'none', label: 'Stay with the task' },
] as const;

// Everything you may change about a task. Only what you edited is sent. When the task is forgotten
// meanwhile, the form stays only if you edited something.
export function TaskChangeForm(props: TaskChangeFormProps): ReactNode {
  const task = props.task;
  const press = usePress('tasks.change', task);
  const isCatchingUp = useCatchingUp('tasks.read');
  const refresh = useTaskRefresh();
  const [draft, setDraft] = useState(() => buildTaskDraft(props.base));
  const built = buildChangeInput(props.base, draft);
  const isForgotten = task === null || task.name === null;
  const startsWhen = isForgotten ? null : task.startsWhen;
  const startedBy = isForgotten ? null : task.startedBy;
  const before = buildTaskDraft(props.base);

  const change = useMutation({
    mutationFn: () => {
      invariant(built.kind === 'change', 'the button is off without a change');

      return runForValue(press, built.input);
    },
    onSuccess: (changed) => {
      props.onChanged(changed.rules);
      props.onClosed();
    },
    onSettled: refresh,
  });

  // A form that you changed nothing in still holds the words of the task.
  if (isForgotten && built.kind === 'nothing') {
    return null;
  }

  return (
    <form
      aria-label="Change this task"
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        change.mutate();
      }}
    >
      {isForgotten && !props.isReadFailed ? (
        <p role="alert">
          This task was forgotten while you wrote, so your change can not be saved to it. What you
          wrote stays here.
        </p>
      ) : null}
      {startsWhen === null ? null : <p>It starts: {startsWhen}</p>}
      {TEXT_FIELDS.filter((one) => !isForgotten || draft[one.name] !== before[one.name]).map(
        (one) => (
          <label className={field} key={one.name}>
            {one.label}
            <textarea
              className={box}
              onChange={(event) => {
                setDraft({ ...draft, [one.name]: event.target.value });
              }}
              rows={one.rows}
              value={draft[one.name]}
            />
          </label>
        ),
      )}
      <label className={field}>
        What its report does
        <select
          className={box}
          onChange={(event) => {
            const picked = REPORTS.find((one) => one.mode === event.target.value);

            setDraft({ ...draft, report: picked?.mode ?? draft.report });
          }}
          value={draft.report}
        >
          {REPORTS.map((one) => (
            <option key={one.mode} value={one.mode}>
              {one.mode === 'wake' && startedBy !== null
                ? `Start a turn of ${startedBy.name} while it is open`
                : one.label}
            </option>
          ))}
        </select>
      </label>
      {TICKS.map((one) => (
        <label className={pageStyles.check} key={one.name}>
          <input
            checked={draft[one.name]}
            onChange={(event) => {
              setDraft({ ...draft, [one.name]: event.target.checked });
            }}
            type="checkbox"
          />
          {one.label}
        </label>
      ))}
      {built.kind === 'wrong' ? <p role="status">{built.sentence}</p> : null}
      <div className={pageStyles.actions}>
        <button
          className={pageStyles.button}
          disabled={isForgotten || built.kind !== 'change' || isCatchingUp || change.isPending}
          type="submit"
        >
          Save the change
        </button>
        <button className={pageStyles.button} onClick={props.onClosed} type="button">
          Leave it as it is
        </button>
      </div>
      <PressWait press={press} />
      {change.isError ? (
        <p role="alert">{describePressError('The task did not change.', change.error)}</p>
      ) : null}
    </form>
  );
}
