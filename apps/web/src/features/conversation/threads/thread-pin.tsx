import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import type { ThreadID } from '../types.ts';

interface ThreadPinProps {
  readonly threadID: ThreadID;
  readonly subject: string;
  readonly isPinned: boolean;
  readonly onChange: (threadID: ThreadID, isPinned: boolean) => void;
}

const pin = css({
  alignItems: 'center',
  borderRadius: 'round',
  color: 'textMuted',
  cursor: 'pointer',
  display: 'inline-flex',
  flexShrink: '0',
  justifyContent: 'center',
  minHeight: { base: '9', _touch: '11' },
  width: { base: '9', _touch: '11' },
  _hover: { backgroundColor: 'raised', color: 'text' },
  _focusVisible: { outline: '2px solid', outlineOffset: '-2px', outlineColor: 'border.focus' },
  '&[aria-pressed=true] svg': {
    color: 'text.onBright',
    backgroundColor: 'bright.yellow',
    transform: 'rotate(18deg)',
  },
  '& svg': { padding: '5px', borderRadius: 'round', width: '28px', height: '28px' },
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
