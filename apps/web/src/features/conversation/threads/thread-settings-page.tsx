import { Page, PageHeader } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { BackLink } from '../../../system/links/back-link.tsx';
import { ThreadSettings } from '../settings/thread-settings.tsx';

export function ThreadSettingsPage(): ReactNode {
  return (
    <Page width="narrow">
      <PageHeader
        back={<BackLink label="Back to threads" to="/threads" />}
        title="Thread settings"
      />
      <ThreadSettings />
    </Page>
  );
}
