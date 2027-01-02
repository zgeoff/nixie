import type { OperationName } from '@heynixie/contract';
import { ConfirmDialog, Pressable } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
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
        <ConfirmDialog
          cancelLabel={props.keepLabel}
          confirmLabel={props.confirmLabel}
          heading={props.heading}
          isDisabled={action.disabled}
          isPending={action.isBusy}
          onCancel={close}
          onConfirm={action.send}
          status={action.feedback}
        >
          {props.question}
        </ConfirmDialog>
      ) : null}
    </>
  );
}
