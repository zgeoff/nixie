import type { ReactNode } from 'react';
import { DialogAnswers } from './dialog-answers.tsx';
import { DialogBody } from './dialog-body.tsx';
import { dialogColumnStyles } from './dialog-column-styles.ts';
import { DialogFooter } from './dialog-footer.tsx';
import { DialogFrame } from './dialog-frame.tsx';
import type { DialogSize, FocusTarget } from './types.ts';

export interface DialogProps {
  readonly heading: string;

  // question, when left out
  readonly size?: DialogSize | undefined;

  // stays in view while the body scrolls
  readonly footer?: ReactNode;

  // what an action waits for and why it stopped, just above the buttons of the footer
  readonly status?: ReactNode;

  // null while an action is in flight, so nothing closes it
  readonly onDismiss: (() => void) | null;

  // true, when left out
  readonly closesOnOutsidePress?: boolean | undefined;

  // takes the focus on closing when the opener is gone; the page's heading, when left out
  readonly returnFocusTo?: FocusTarget | undefined;
  readonly children: ReactNode;
}

// Put data-dialog-focus on the part that takes the focus on opening, such as the safe choice.
export function Dialog(props: DialogProps): ReactNode {
  const footer = props.footer;
  const size = props.size ?? 'question';

  return (
    <DialogFrame
      closesOnOutsidePress={props.closesOnOutsidePress ?? true}
      heading={props.heading}
      onDismiss={props.onDismiss}
      returnFocusTo={props.returnFocusTo}
      size={size}
    >
      <div className={dialogColumnStyles}>
        <DialogBody heading={props.heading}>{props.children}</DialogBody>
        {footer === undefined || footer === null ? null : (
          <DialogFooter size={size} status={props.status}>
            <DialogAnswers>{footer}</DialogAnswers>
          </DialogFooter>
        )}
      </div>
    </DialogFrame>
  );
}
