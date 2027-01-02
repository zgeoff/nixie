import type { ReactNode } from 'react';
import { useId } from 'react';
import { Pressable } from '../pressable/pressable.tsx';
import { DialogAnswers } from './dialog-answers.tsx';
import { DialogBody } from './dialog-body.tsx';
import { dialogColumnStyles } from './dialog-column-styles.ts';
import { DialogFooter } from './dialog-footer.tsx';
import { DialogFrame } from './dialog-frame.tsx';
import type { FocusTarget } from './types.ts';

export interface ConfirmDialogProps {
  readonly heading: string;
  readonly confirmLabel: string;

  // has the focus on opening
  readonly cancelLabel: string;
  readonly isPending: boolean;

  // main: for a question whose answer you can change later
  readonly tone?: 'main' | 'destructive' | undefined;

  // turns off the confirm button alone
  readonly isDisabled?: boolean | undefined;
  readonly status?: ReactNode;
  readonly returnFocusTo?: FocusTarget | undefined;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;

  // what happens once it is confirmed
  readonly children: ReactNode;
}

// Asks before something happens. Enter on opening gives the safe answer.
export function ConfirmDialog(props: ConfirmDialogProps): ReactNode {
  const isPending = props.isPending;
  const consequenceID = useId();

  return (
    <DialogFrame
      closesOnOutsidePress
      describedBy={consequenceID}
      heading={props.heading}
      onDismiss={isPending ? null : props.onCancel}
      returnFocusTo={props.returnFocusTo}
      size="question"
    >
      <div className={dialogColumnStyles}>
        <DialogBody contentID={consequenceID} heading={props.heading}>
          {props.children}
        </DialogBody>
        <DialogFooter size="question" status={props.status}>
          <DialogAnswers>
            <Pressable
              disabled={isPending || props.isDisabled === true}
              kind={props.tone === 'main' ? 'sky' : 'pink'}
              label={props.confirmLabel}
              onClick={props.onConfirm}
              size="medium"
            />
            <Pressable
              data-dialog-focus=""
              disabled={isPending}
              kind="plain"
              label={props.cancelLabel}
              onClick={props.onCancel}
              size="medium"
            />
          </DialogAnswers>
        </DialogFooter>
      </div>
    </DialogFrame>
  );
}
