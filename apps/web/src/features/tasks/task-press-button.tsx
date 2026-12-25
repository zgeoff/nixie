import type { InputOf, OperationName } from '@heynixie/contract';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useTaskRefresh } from './use-task-refresh.ts';

export interface TaskPressButtonProps<Name extends OperationName> {
  readonly operation: Name;
  readonly input: InputOf<Name>;
  readonly label: string;

  // the read that showed what the press changes, and what it showed
  readonly shownBy: OperationName;
  readonly shown: unknown;

  // what to say when it fails, such as: The task did not pause.
  readonly failure: string;
  readonly onDone?: () => void;
}

// One button that changes a task at once, with how the press went.
export function TaskPressButton<Name extends OperationName>(
  props: TaskPressButtonProps<Name>,
): ReactNode {
  const press = usePress(props.operation, props.shown);
  const isCatchingUp = useCatchingUp(props.shownBy);
  const refresh = useTaskRefresh();

  const change = useMutation({
    mutationFn: () => runOperation(press, props.input),
    onSuccess: () => {
      props.onDone?.();
    },
    onSettled: refresh,
  });

  return (
    <>
      <button
        className={pageStyles.button}
        disabled={isCatchingUp || change.isPending}
        onClick={() => {
          change.mutate();
        }}
        type="button"
      >
        {props.label}
      </button>
      <PressWait press={press} />
      {change.isError ? (
        <p role="alert">{describePressError(props.failure, change.error)}</p>
      ) : null}
    </>
  );
}
