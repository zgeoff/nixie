import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import { toThreadPath } from './to-thread-path.ts';

export interface ThreadLinkProps {
  readonly threadID: string;

  // whether this is the main conversation, which has a page of its own
  readonly isMain?: boolean;

  // the message that the page opens at
  readonly messageID?: string | undefined;
  readonly children: ReactNode;
}

export function ThreadLink(props: ThreadLinkProps): ReactNode {
  const isMain = props.isMain === true || props.threadID === CONVERSATION_THREAD_ID;

  return (
    <Link
      className={pageStyles.link}
      search={props.messageID === undefined ? {} : { message: props.messageID }}
      to={isMain ? '/' : toThreadPath(props.threadID)}
    >
      {props.children}
    </Link>
  );
}
