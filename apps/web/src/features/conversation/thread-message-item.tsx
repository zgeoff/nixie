import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useThreadOrigin } from '../../system/subjects/use-thread-origin.ts';
import { toMessageAnchor } from './to-message-anchor.ts';

export interface ThreadMessageItemProps {
  readonly messageID: string;
  readonly atMs: number;

  // the thread that sent the message
  readonly threadID: string;

  // the message in full, for a thread that has no page
  readonly children: ReactNode;
}

const quiet = css({ color: 'textMuted', fontSize: 'sm' });

// A message from another thread, with a link to that thread.
export function ThreadMessageItem(props: ThreadMessageItemProps): ReactNode {
  const read = useThreadOrigin({ threadID: props.threadID, atMs: props.atMs });
  const origin = read.origin;

  if (origin === null && !read.isPending) {
    return props.children;
  }

  return (
    <li className={quiet} id={toMessageAnchor(props.messageID)}>
      {origin === null ? (
        'Received a message…'
      ) : (
        <Link className={pageStyles.link} hash={origin.hash ?? ''} to={origin.to}>
          Received a message from {origin.label}
        </Link>
      )}
    </li>
  );
}
