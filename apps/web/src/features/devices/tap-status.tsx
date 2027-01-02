import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import type { PressWaitProps } from '../../system/act/press-wait.tsx';

interface TapStatusProps extends PressWaitProps {
  readonly error: unknown;

  // what did not happen, such as: The passkey was not removed.
  readonly children: string;
}

// What a confirmed step waits for, and why it stopped. While the browser wants another press, the safe
// answer has the focus, because the button you pressed is off.
export function TapStatus(props: TapStatusProps): ReactNode {
  const ref = useRef<HTMLDivElement>(null);
  const wantsPress = props.press.openSheet !== null;

  useEffect(() => {
    if (wantsPress) {
      ref.current
        ?.closest('dialog')
        ?.querySelector<HTMLButtonElement>('[data-dialog-focus]')
        ?.focus();
    }
  }, [wantsPress]);

  return (
    <div ref={ref}>
      <PressWait press={props.press} />
      <PressError error={props.error}>{props.children}</PressError>
    </div>
  );
}
