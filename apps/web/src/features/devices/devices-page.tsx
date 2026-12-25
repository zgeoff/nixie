import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { BrowserList } from './browser-list.tsx';

// Every browser signed in to nixie, so you can sign out a lost phone from any other.
export function DevicesPage(): ReactNode {
  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Devices</h1>
      <BrowserList />
    </main>
  );
}
