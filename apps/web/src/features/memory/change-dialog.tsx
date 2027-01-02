import { ConfirmDialog, FormDialog } from '@heynixie/design-system';
import type { ComponentProps, ReactNode } from 'react';
import type { BulkChange } from './types.ts';

interface ChangeDialogProps extends ComponentProps<typeof ConfirmDialog> {
  readonly change: BulkChange;
}

// Asks before a change. Only a forget asks in pink, because you can undo each of the others.
export function ChangeDialog(props: ChangeDialogProps): ReactNode {
  const { change, ...question } = props;

  return change === 'forget' ? (
    <ConfirmDialog {...question} />
  ) : (
    <FormDialog
      cancelLabel={question.cancelLabel}
      canSubmit={question.isDisabled !== true}
      heading={question.heading}
      isPending={question.isPending}
      onClose={question.onCancel}
      onSubmit={question.onConfirm}
      startsAtCancel={change !== 'move'}
      status={question.status}
      submitLabel={question.confirmLabel}
    >
      {question.children}
    </FormDialog>
  );
}
