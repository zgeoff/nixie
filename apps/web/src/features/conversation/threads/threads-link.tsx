import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useWebModules } from '../../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';

export function ThreadsLink(): ReactNode {
  const hasThreadNavigation = useWebModules().some(
    (module) => module.area === 'Yap' && module.Sidebar !== undefined,
  );

  return hasThreadNavigation ? null : (
    <Link className={pageStyles.link} to="/threads">
      Threads
    </Link>
  );
}
