import { css } from '@heynixie/styled-system';
import type { ComponentProps, KeyboardEvent } from 'react';
import { Pressable } from '../pressable/pressable.tsx';

const rowStyles = css({ alignItems: 'center', display: 'flex', flexShrink: 0, gap: '12' });

export interface ConfirmButtonsProps extends Omit<
  ComponentProps<'div'>,
  'aria-label' | 'children' | 'className' | 'role' | 'style'
> {
  readonly cancelLabel: string;
  readonly confirmLabel: string;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
  readonly question: string;
}

// The two answers to a question about something that can't be undone. The safe one has the focus, and
// Escape gives it. The caller shows the question itself.
export function ConfirmButtons(props: ConfirmButtonsProps) {
  const { cancelLabel, confirmLabel, onCancel, onConfirm, onKeyDown, question, ...divProps } =
    props;

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event);

    if (event.key === 'Escape') {
      event.stopPropagation();

      onCancel();
    }
  };

  return (
    <div
      {...divProps}
      aria-label={question}
      className={rowStyles}
      onKeyDown={handleKeyDown}
      role="group"
    >
      <Pressable kind="pink" label={confirmLabel} onClick={onConfirm} size="medium" />
      <Pressable autoFocus kind="plain" label={cancelLabel} onClick={onCancel} size="medium" />
    </div>
  );
}
