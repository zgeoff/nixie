import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';

export interface ScreenSwitchProps {
  // whether the screen is on now
  readonly isOn: boolean;

  // for a page with a look of its own
  readonly className?: string;

  // Hears whether the last press failed, for a page that hides this button on its own.
  readonly onFailedChange?: (hasFailed: boolean) => void;
}

// Switches this browser's own screen, which nobody else can.
export function ScreenSwitch(props: ScreenSwitchProps): ReactNode {
  const press = usePress('screens.switch', props.isOn);

  const change = useMutation({
    mutationFn: () => runForValue(press, { isOn: !props.isOn }),
    onMutate: () => {
      props.onFailedChange?.(false);
    },
    onError: () => {
      props.onFailedChange?.(true);
    },
  });

  return (
    <>
      <button
        className={props.className ?? pageStyles.button}
        disabled={change.isPending}
        onClick={() => {
          change.mutate();
        }}
        type="button"
      >
        {props.isOn ? 'Switch off screen' : 'Switch on screen'}
      </button>
      {change.isError ? (
        <p role="alert">The screen did not switch. {describeRequestError(change.error)}</p>
      ) : null}
    </>
  );
}
