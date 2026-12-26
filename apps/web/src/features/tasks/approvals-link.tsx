import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';

export interface ApprovalsLinkProps {
  readonly children: string;
}

export function ApprovalsLink(props: ApprovalsLinkProps): ReactNode {
  return (
    <Link className={pageStyles.link} to="/approvals">
      {props.children}
    </Link>
  );
}
