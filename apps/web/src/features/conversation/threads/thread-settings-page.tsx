import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { ThreadSettings } from '../settings/thread-settings.tsx';

export function ThreadSettingsPage(): ReactNode {
  return (
    <main className={pageStyles.page}>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Thread settings</h1>
        <Link className={pageStyles.link} to="/threads">
          Back to threads
        </Link>
      </div>
      <ThreadSettings />
    </main>
  );
}
