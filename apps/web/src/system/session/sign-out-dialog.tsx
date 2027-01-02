import { ConfirmDialog } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { describeLostMessages } from '../unsent/describe-lost-messages.ts';

interface SignOutDialogProps {
  readonly lost: number;
  readonly pending: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
  readonly children?: ReactNode;
}

export function SignOutDialog(props: SignOutDialogProps): ReactNode {
  const remove = props.lost === 1 ? 'Sign out and remove it' : 'Sign out and remove them';

  return (
    <ConfirmDialog
      cancelLabel="Stay signed in"
      confirmLabel={props.lost === 0 ? 'Sign out now' : remove}
      heading="Sign out"
      isPending={props.pending}
      onCancel={props.onCancel}
      onConfirm={props.onConfirm}
      status={props.children}
    >
      <p role="status">
        {props.lost === 0 ? 'Sign out of this browser?' : describeLostMessages(props.lost)}
      </p>
    </ConfirmDialog>
  );
}
