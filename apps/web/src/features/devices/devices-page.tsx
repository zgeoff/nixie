import { Page, PageHeader } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { BrowserList } from './browser-list.tsx';

// Every browser signed in to nixie, so you can sign out a lost phone from any other.
export function DevicesPage(): ReactNode {
  return (
    <Page>
      <PageHeader title="Devices" />
      <BrowserList />
    </Page>
  );
}
