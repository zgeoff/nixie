import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { pageStyles } from '../shell/page-styles.ts';

export interface ActivityLinkProps {
  readonly actionID: string;
  readonly children: string;
}

// Opens the activity page with the one action, already open.
export function ActivityLink(props: ActivityLinkProps): ReactNode {
  return (
    <Link className={pageStyles.link} search={{ action: props.actionID }} to="/activity">
      {props.children}
    </Link>
  );
}
