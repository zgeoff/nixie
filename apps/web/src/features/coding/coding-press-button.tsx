import type { InputOf, OperationName } from '@heynixie/contract';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { CODING_READS } from './constants.ts';
import { useCodingRefresh } from './use-coding-refresh.ts';

export interface CodingPressButtonProps<Name extends OperationName> {
  readonly operation: Name;
  readonly input: InputOf<Name>;
  readonly label: string;

  // the read that showed what the press changes, and what it showed
  readonly shownBy: (typeof CODING_READS)[number];
  readonly shown: unknown;

  // what to say when it fails, such as: The session did not stop.
  readonly failure: string;
  readonly onDone?: () => void;
}

// One button that changes a session or the service at once, with how the press went.
export function CodingPressButton<Name extends OperationName>(
  props: CodingPressButtonProps<Name>,
): ReactNode {
  const press = usePress(props.operation, props.shown);
  const isCatchingUp = useCatchingUp(props.shownBy);
  const refresh = useCodingRefresh();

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
