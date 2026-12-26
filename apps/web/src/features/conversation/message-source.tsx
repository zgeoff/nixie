import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useThreadOrigin } from './use-thread-origin.ts';

export interface MessageSourceProps {
  readonly threadID: string;
  readonly atMs: number;
}

// The page of the thread that a message tells of, such as a task's. It shows nothing for a thread
// that has no page.
export function MessageSource(props: MessageSourceProps): ReactNode {
  const read = useThreadOrigin({ threadID: props.threadID, atMs: props.atMs });
  const origin = read.origin;

  return origin === null ? null : (
    <Link className={pageStyles.link} hash={origin.hash ?? ''} to={origin.to}>
      {origin.label}
    </Link>
  );
}
