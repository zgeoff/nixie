import type { OperationName } from '@heynixie/contract';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { useCodingAction } from './coding-press-button.tsx';
import type { CodingPressButtonProps } from './coding-press-button.tsx';

interface CodingConfirmationProps<Name extends OperationName> extends CodingPressButtonProps<Name> {
  readonly heading: string;
  readonly question: string;
  readonly confirmLabel: string;
  readonly keepLabel: string;
}

export function CodingConfirmation<Name extends OperationName>(
  props: CodingConfirmationProps<Name>,
): ReactNode {
  const [open, setOpen] = useState(false);

  const close = () => {
    setOpen(false);
  };

  const action = useCodingAction(props, close);

  return (
    <>
      <Pressable
        kind="plain"
        size="medium"
        label={props.label}
        disabled={action.disabled}
        onClick={() => {
          action.reset();

          setOpen(true);
        }}
      />
      {open ? (
        <ConfirmationDialog heading={props.heading} onDismiss={action.pending ? null : close}>
          <p>{props.question}</p>
          <ConfirmButtons
            cancelLabel={props.keepLabel}
            confirmLabel={props.confirmLabel}
            disabled={action.disabled}
            pending={action.pending}
            onCancel={close}
            onConfirm={action.send}
          />
          {action.feedback}
        </ConfirmationDialog>
      ) : null}
    </>
  );
}
