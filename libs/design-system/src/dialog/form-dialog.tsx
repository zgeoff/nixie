import type { ReactNode } from 'react';
import { useState } from 'react';
import { Pressable } from '../pressable/pressable.tsx';
import { DialogAnswers } from './dialog-answers.tsx';
import { DialogBody } from './dialog-body.tsx';
import { dialogColumnStyles } from './dialog-column-styles.ts';
import { DialogFooter } from './dialog-footer.tsx';
import { DialogFrame } from './dialog-frame.tsx';
import type { FocusTarget } from './types.ts';

export interface FormDialogProps {
  readonly heading: string;

  // form, when left out
  readonly size?: 'form' | 'wide' | undefined;
  readonly submitLabel: string;

  // Cancel, when left out
  readonly cancelLabel?: string | undefined;

  // for a form that opens unasked, so a phone shows no keyboard over it
  readonly startsAtCancel?: boolean | undefined;

  // the sky or the pink submit button; main, when left out
  readonly tone?: 'destructive' | 'main' | undefined;
  readonly isPending: boolean;
  readonly canSubmit?: boolean | undefined;

  // for a control that fires no input event; typing is noticed without it
  readonly hasChanges?: boolean | undefined;

  // the passkey wait and the errors, just above the buttons
  readonly status?: ReactNode;
  readonly returnFocusTo?: FocusTarget | undefined;
  readonly onSubmit: () => void;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

// A form in a dialog. An outside press closes it only while nothing is typed in it.
export function FormDialog(props: FormDialogProps): ReactNode {
  const isPending = props.isPending;
  const size = props.size ?? 'form';
  const [hasTyping, setHasTyping] = useState(false);
  const canSubmit = props.canSubmit !== false && !isPending;

  return (
    <DialogFrame
      closesOnOutsidePress={!hasTyping && props.hasChanges !== true}
      heading={props.heading}
      onDismiss={isPending ? null : props.onClose}
      returnFocusTo={props.returnFocusTo}
      size={size}
    >
      <form
        aria-label={props.heading}
        className={dialogColumnStyles}
        onInput={() => {
          setHasTyping(true);
        }}
        onSubmit={(event) => {
          event.preventDefault();

          if (canSubmit) {
            props.onSubmit();
          }
        }}
      >
        <DialogBody heading={props.heading}>{props.children}</DialogBody>
        <DialogFooter size={size} status={props.status}>
          <DialogAnswers>
            <Pressable
              disabled={!canSubmit}
              kind={props.tone === 'destructive' ? 'pink' : 'sky'}
              label={props.submitLabel}
              size="medium"
              type="submit"
            />
            <Pressable
              data-dialog-focus={props.startsAtCancel === true ? '' : undefined}
              disabled={isPending}
              kind="plain"
              label={props.cancelLabel ?? 'Cancel'}
              onClick={props.onClose}
              size="medium"
            />
          </DialogAnswers>
        </DialogFooter>
      </form>
    </DialogFrame>
  );
}
