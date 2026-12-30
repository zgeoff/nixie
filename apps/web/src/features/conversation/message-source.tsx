import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useThreadOrigin } from '../../system/subjects/use-thread-origin.ts';
import type { ThreadID } from './types.ts';

export interface MessageSourceProps {
  readonly threadID: ThreadID;
  readonly atMs: number;
}

// Links to the thread a message came from when that thread has a page.
export function MessageSource(props: MessageSourceProps): ReactNode {
  const read = useThreadOrigin({ threadID: props.threadID, atMs: props.atMs });
  const origin = read.origin;

  return origin === null ? null : (
    <Link className={pageStyles.link} hash={origin.hash ?? ''} to={origin.to}>
      {origin.label}
    </Link>
  );
}
