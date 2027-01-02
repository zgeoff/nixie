import type { ReactNode } from 'react';
import { useId } from 'react';
import { ConfirmButtons } from '../design/confirm-buttons/confirm-buttons.tsx';
import { ConfirmationDialog } from '../design/confirmation-dialog/confirmation-dialog.tsx';
import { pageStyles } from '../shell/page-styles.ts';
import { describeLostMessages } from '../unsent/describe-lost-messages.ts';

interface SignOutDialogProps {
  readonly lost: number;
  readonly pending: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
  readonly children?: ReactNode;
}

export function SignOutDialog(props: SignOutDialogProps): ReactNode {
  const id = useId();
  const remove = props.lost === 1 ? 'Sign out and remove it' : 'Sign out and remove them';

  return (
    <ConfirmationDialog heading="Sign out" onDismiss={props.pending ? null : props.onCancel}>
      <div aria-label="Sign out" className={pageStyles.stack} role="group">
        <p id={id} role="status">
          {props.lost === 0 ? 'Sign out of this browser?' : describeLostMessages(props.lost)}
        </p>
        {props.children}
        <ConfirmButtons
          cancelLabel="Stay signed in"
          confirmLabel={props.lost === 0 ? 'Sign out now' : remove}
          confirmDescriptionID={id}
          pending={props.pending}
          disabled={props.pending}
          onCancel={props.onCancel}
          onConfirm={props.onConfirm}
        />
      </div>
    </ConfirmationDialog>
  );
}
