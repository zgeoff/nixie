import type { ReactNode } from 'react';
import { BackLink } from '../../../system/design/back-link/back-link.tsx';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { ThreadSettings } from '../settings/thread-settings.tsx';

export function ThreadSettingsPage(): ReactNode {
  return (
    <main className={pageStyles.page}>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Thread settings</h1>
        <BackLink to="/threads" label="Back to threads" />
      </div>
      <ThreadSettings />
    </main>
  );
}
