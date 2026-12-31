import type { ReactNode } from 'react';
import { css } from '../../../styled-system/css';
import type { ThreadID } from '../types.ts';

interface ThreadPinProps {
  readonly threadID: ThreadID;
  readonly subject: string;
  readonly isPinned: boolean;
  readonly onChange: (threadID: ThreadID, isPinned: boolean) => void;
}

const pin = css({
  alignItems: 'center',
  borderRadius: 'lg',
  color: 'textMuted',
  cursor: 'pointer',
  display: 'inline-flex',
  flexShrink: '0',
  justifyContent: 'center',
  minHeight: { base: '9', _touch: '11' },
  width: { base: '9', _touch: '11' },
  _hover: { backgroundColor: 'raised', color: 'text' },
  '&[aria-pressed=true]': { color: 'link' },
});

export function ThreadPin(props: ThreadPinProps): ReactNode {
  const label = `${props.isPinned ? 'Unpin' : 'Pin'} ${props.subject}`;

  return (
    <button
      aria-label={label}
      aria-pressed={props.isPinned}
      className={pin}
      onClick={() => {
        props.onChange(props.threadID, !props.isPinned);
      }}
      title={`${label} in this browser`}
      type="button"
    >
      <svg
        aria-hidden="true"
        width="17"
        height="17"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <path fill={props.isPinned ? 'currentColor' : 'none'} d="M7 3h10l-1 8 3 4H5l3-4z" />
        <path d="M12 15v6" />
      </svg>
    </button>
  );
}
