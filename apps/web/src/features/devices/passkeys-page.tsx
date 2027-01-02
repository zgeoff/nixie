import { Page, PageHeader } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { PressLink } from '../../system/links/press-link.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { AutoLock } from './auto-lock.tsx';
import { PasskeyList } from './passkey-list.tsx';

export function PasskeysPage(): ReactNode {
  const lock = useWebModules()
    .flatMap((module) => module.settingsPanels ?? [])
    .find((panel) => panel.Content === AutoLock);

  return (
    <Page>
      <PageHeader
        actions={
          lock === undefined ? null : (
            <PressLink kind="plain" label="Auto-lock" size="medium" to={lock.page.to} />
          )
        }
        title="Passkeys"
      />
      <PasskeyList />
      {lock === undefined ? <AutoLock isOnPasskeysPage /> : null}
    </Page>
  );
}
