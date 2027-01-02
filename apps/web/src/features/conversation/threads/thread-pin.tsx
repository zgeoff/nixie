import { Pressable } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import type { ThreadID } from '../types.ts';

interface ThreadPinProps {
  readonly threadID: ThreadID;
  readonly subject: string;
  readonly isPinned: boolean;
  readonly onChange: (threadID: ThreadID, isPinned: boolean) => void;
}

export function ThreadPin(props: ThreadPinProps): ReactNode {
  const label = `${props.isPinned ? 'Unpin' : 'Pin'} ${props.subject}`;

  return (
    <Pressable
      aria-label={label}
      aria-pressed={props.isPinned}
      data-focus-key={`pin/${props.threadID}`}
      icon="pin"
      kind="quiet"
      onClick={() => {
        props.onChange(props.threadID, !props.isPinned);
      }}
      shape="round"
      size="small"
      title={`${label} in this browser`}
    />
  );
}
