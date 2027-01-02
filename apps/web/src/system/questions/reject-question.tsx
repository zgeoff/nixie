import type { ReactNode } from 'react';
import { ConfirmButtons } from '../design/confirm-buttons/confirm-buttons.tsx';
import { TextAction } from '../design/text-action/text-action.tsx';
import { pageStyles } from '../shell/page-styles.ts';

interface RejectQuestionProps {
  readonly canCancelHeld: boolean;
  readonly disabled: boolean;
  readonly isPending: boolean;
  readonly isRejecting: boolean;
  readonly label: string;
  readonly onAsk: () => void;
  readonly onConfirm: () => void;
  readonly onKeep: () => void;
  readonly children: ReactNode;
}

export function RejectQuestion(props: RejectQuestionProps): ReactNode {
  if (!props.isRejecting) {
    return props.canCancelHeld ? (
      <div>
        <TextAction size="quiet" disabled={props.disabled} onClick={props.onAsk}>
          Cancel approved action
        </TextAction>
      </div>
    ) : null;
  }

  return (
    <div className={pageStyles.stack}>
      {props.children}
      <ConfirmButtons
        disabled={props.disabled}
        pending={props.isPending}
        confirmLabel={props.label}
        cancelLabel="Keep it"
        onConfirm={props.onConfirm}
        onCancel={props.onKeep}
      />
    </div>
  );
}
