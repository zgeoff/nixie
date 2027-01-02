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
  // The dialog records the previous focus before it opens and focuses the safe choice itself.
  if (button?.closest('dialog') === null) {
    button.focus();
  }
}
