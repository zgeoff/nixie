import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { toThreadPath } from './to-thread-path.ts';

export interface ThreadLinkProps {
  readonly threadID: string;

  // the message that the page opens at
  readonly messageID?: string | undefined;
  readonly children: ReactNode;
}

export function ThreadLink(props: ThreadLinkProps): ReactNode {
  return (
    <Link
      className={pageStyles.link}
      search={props.messageID === undefined ? {} : { message: props.messageID }}
      to={toThreadPath(props.threadID)}
    >
      {props.children}
    </Link>
  );
}
