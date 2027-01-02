import type { ReactNode, Ref } from 'react';
import { css, cx } from '../../../styled-system/css';
import { focusRingStyles } from '../focus-ring/focus-ring-styles.ts';

interface EditButtonProps {
  readonly label: string;
  readonly onClick: () => void;
  readonly ref?: Ref<HTMLButtonElement>;
}

const pencil = css({
  display: 'grid',
  placeItems: 'center',
  cursor: 'pointer',
  flexShrink: '0',
  borderRadius: 'round',
  color: 'text.muted',
  width: '11',
  height: '11',
  _hover: { backgroundColor: 'bg.slip', color: 'text' },
});

export function EditButton(props: EditButtonProps): ReactNode {
  return (
    <button
      ref={props.ref}
      type="button"
      className={cx(pencil, focusRingStyles)}
      aria-label={props.label}
      aria-haspopup="dialog"
      title={props.label}
      onClick={props.onClick}
    >
      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      >
        <path d="M4 16 16.5 3.5a2.83 2.83 0 0 1 4 4L8 20l-5 1zM14 6l4 4" />
      </svg>
    </button>
  );
}
