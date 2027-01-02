import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { AutoLock } from './auto-lock.tsx';
import { PasskeyList } from './passkey-list.tsx';

export function PasskeysPage(): ReactNode {
  const lock = useWebModules()
    .flatMap((module) => module.settingsPanels ?? [])
    .find((panel) => panel.Content === AutoLock);

  return (
    <main className={pageStyles.page}>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Passkeys</h1>
        {lock === undefined ? null : (
          <Link to={lock.page.to} className={pageStyles.sectionLink}>
            Auto-lock
          </Link>
        )}
      </div>
      <PasskeyList />
      {lock === undefined ? <AutoLock isOnPasskeysPage /> : null}
    </main>
  );
}
