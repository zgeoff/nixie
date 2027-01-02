import type { InputOf, OperationName } from '@heynixie/contract';
import { Pressable } from '@heynixie/design-system';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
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
}

// One button that changes a session or the service at once, with how the press went.
export function CodingPressButton<Name extends OperationName>(
  props: CodingPressButtonProps<Name>,
): ReactNode {
  const action = useCodingAction(props);

  return (
    <>
      <Pressable
        kind="plain"
        size="medium"
        label={props.label}
        disabled={action.disabled}
        onClick={action.send}
      />
      {action.feedback}
    </>
  );
}

export function useCodingAction<Name extends OperationName>(
  props: CodingPressButtonProps<Name>,
  onDone?: () => void,
) {
  const press = usePress(props.operation, props.shown);
  const isCatchingUp = useCatchingUp(props.shownBy);
  const refresh = useCodingRefresh();

  const change = useMutation({
    mutationFn: () => runOperation(press, props.input),
    onSuccess: () => {
      onDone?.();
    },
    onSettled: refresh,
  });

  return {
    disabled: isCatchingUp || change.isPending,

    // false while a dialog offers the passkey button, which can wait for good
    isBusy: change.isPending && press.openSheet === null,
    reset: change.reset,
    send: () => {
      change.mutate();
    },
    feedback: (
      <>
        <PressWait press={press} />
        <PressError error={change.error}>{props.failure}</PressError>
      </>
    ),
  };
}
