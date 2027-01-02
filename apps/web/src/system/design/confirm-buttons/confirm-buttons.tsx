import type { ComponentProps, KeyboardEvent } from 'react';
import { css } from '../../../styled-system/css';
import { Pressable } from '../pressable/pressable.tsx';

const rowStyles = css({
  alignItems: 'center',
  display: 'flex',
  flexShrink: 0,
  maxWidth: 'full',
  gap: '12px',
  flexWrap: 'wrap',
});

export interface ConfirmButtonsProps extends Omit<
  ComponentProps<'div'>,
  'aria-label' | 'children' | 'className' | 'role' | 'style'
> {
  readonly disabled: boolean;
  readonly pending: boolean;
  readonly cancelLabel: string;
  readonly confirmLabel: string;
  readonly confirmDescriptionID?: string;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}

// The two answers to a question about something that can't be undone. The safe one has the focus, and
// Escape gives it. The caller groups them with the question.
export function ConfirmButtons(props: ConfirmButtonsProps) {
  const {
    disabled,
    pending,
    cancelLabel,
    confirmLabel,
    confirmDescriptionID,
    onCancel,
    onConfirm,
    onKeyDown,
    ...divProps
  } = props;

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event);

    if (event.key === 'Escape' && !pending) {
      event.stopPropagation();

      onCancel();
    }
  };

  return (
    <div {...divProps} className={rowStyles} onKeyDown={handleKeyDown}>
      <Pressable
        disabled={disabled}
        kind="pink"
        label={confirmLabel}
        aria-describedby={confirmDescriptionID}
        onClick={onConfirm}
        size="medium"
      />
      <Pressable
        disabled={pending}
        data-dialog-focus=""
        ref={focusCancel}
        kind="plain"
        label={cancelLabel}
        onClick={onCancel}
        size="medium"
      />
    </div>
  );
}

function focusCancel(button: HTMLButtonElement | null) {
  // A dialog takes focus on opening. A new choice inside an already open dialog takes its own.
  if (button?.closest('dialog:not([open])') === null) {
    button.focus();
  }
}
