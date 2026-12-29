import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';

interface Props {
  readonly threadID: string;
}

export function ReminderDestination(props: Props): ReactNode {
  const linkThread = useWebModules().find((module) => module.linkThread !== undefined)?.linkThread;

  if (linkThread === undefined) {
    return <span className={pageStyles.muted}>Thread {props.threadID}</span>;
  }

  return (
    <Link className={pageStyles.link} to={linkThread(props.threadID)}>
      Open thread
    </Link>
  );
}
