import type { ReactNode } from 'react';
import { BackLink } from '../../../system/design/back-link/back-link.tsx';
import { useWebModules } from '../../../system/modules/use-web-modules.ts';

export function ThreadsLink(): ReactNode {
  const hasThreadNavigation = useWebModules().some(
    (module) => module.area === 'Yap' && module.Sidebar !== undefined,
  );

  return hasThreadNavigation ? null : <BackLink to="/threads" label="Threads" />;
}
