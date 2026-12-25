import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';

export interface PageLinkProps {
  readonly to: string;
  readonly children: ReactNode;
}

// A link to another feature's page, or nothing in an app that lacks the page.
export function PageLink(props: PageLinkProps): ReactNode {
  const modules = useWebModules();

  const hasPage = modules.some(
    (module) => module.nav?.some((entry) => entry.to === props.to) === true,
  );

  return hasPage ? (
    <Link className={pageStyles.link} to={props.to}>
      {props.children}
    </Link>
  ) : null;
}
