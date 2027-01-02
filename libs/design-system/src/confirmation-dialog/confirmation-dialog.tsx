import type { ReactNode } from 'react';
import { Dialog } from '../dialog/dialog.tsx';

interface ConfirmationDialogProps {
  readonly heading: string;
  readonly children: ReactNode;
  readonly size?: 'form';

  // Keep the choice on screen while the operation is in flight.
  readonly onDismiss: (() => void) | null;
}

// The old shell, for the screens that have not moved to the dialogs that replace it.
export function ConfirmationDialog(props: ConfirmationDialogProps): ReactNode {
  return <Dialog {...props} />;
}
