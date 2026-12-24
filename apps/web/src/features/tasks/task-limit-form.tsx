import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatMeter } from './format-meter.ts';
import { parseMeterText } from './parse-meter-text.ts';
import type { Task } from './types.ts';
import { useTaskRefresh } from './use-task-refresh.ts';

export interface TaskLimitFormProps {
  readonly taskID: string;
  readonly run: NonNullable<Task['run']>;
  readonly shownBy: 'tasks.list' | 'tasks.read';
}

// What a run held at its limit used, with a field for each new limit. The raise is for this run alone.
export function TaskLimitForm(props: TaskLimitFormProps): ReactNode {
  const run = props.run;
  const press = usePress('tasks.raise-limits', run);
  const isCatchingUp = useCatchingUp(props.shownBy);
  const refresh = useTaskRefresh();
  const [turnsText, setTurnsText] = useState('');
  const [dollarsText, setDollarsText] = useState('');
  const turns = parseMeterText('turns', turnsText);
  const dollars = parseMeterText('dollars', dollarsText);
  const isEmpty = turns === null && dollars === null;
  const isWrong = turns === 'wrong' || dollars === 'wrong';

  const raise = useMutation({
    mutationFn: () =>
      runOperation(press, {
        taskID: props.taskID,
        ...(typeof turns === 'number' ? { turns } : {}),
        ...(typeof dollars === 'number' ? { dollars } : {}),
      }),
    onSettled: refresh,
  });

  return (
    <form
      aria-label="Raise its limit"
      className={pageStyles.form}
      onSubmit={(event) => {
        event.preventDefault();
        raise.mutate();
      }}
    >
      <p>
        This run used {formatMeter('turns', run.used.turns, run.limits.turns)} and{' '}
        {formatMeter('dollars', run.used.dollars, run.limits.dollars)}. It goes on once you raise
        its limit.
      </p>
      {run.limits.turns === null ? null : (
        <label>
          New limit of turns{' '}
          <input
            inputMode="numeric"
            onChange={(event) => {
              setTurnsText(event.target.value);
            }}
            value={turnsText}
          />
        </label>
      )}
      {run.limits.dollars === null ? null : (
        <label>
          New limit of dollars{' '}
          <input
            inputMode="decimal"
            onChange={(event) => {
              setDollarsText(event.target.value);
            }}
            value={dollarsText}
          />
        </label>
      )}
      <button
        className={pageStyles.button}
        disabled={isEmpty || isWrong || isCatchingUp || raise.isPending}
        type="submit"
      >
        Raise and go on
      </button>
      {isWrong ? <p role="status">Write a number above 0. Turns have no decimals.</p> : null}
      <PressWait press={press} />
      {raise.isError ? (
        <p role="alert">{describePressError('The limit was not raised.', raise.error)}</p>
      ) : null}
    </form>
  );
}
