import { Icon, Loading, Notice, Page, PageHeader } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { AccountControls } from '../../system/modules/account-controls.tsx';
import { AccountsLink } from '../../system/modules/accounts-link.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { DoNotDisturbSwitch } from './do-not-disturb-switch.tsx';
import { SettingsForm } from './settings-form.tsx';
import type { CallsRead } from './types.ts';

export function CallSettingsPage(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'calls.read', {}));

  return (
    <Page>
      <PageHeader
        actions={<AccountsLink />}
        icon={<Icon name="call" size="26" />}
        title="Call settings"
      />
      {read.isPending ? <Loading>Loading your calls…</Loading> : null}
      <ReadProblem read={read}>Your calls did not load.</ReadProblem>
      {read.data === undefined ? null : <LoadedSettings read={read.data} />}
    </Page>
  );
}

interface LoadedSettingsProps {
  readonly read: CallsRead;
}

function LoadedSettings(props: LoadedSettingsProps): ReactNode {
  const read = props.read;
  const settings = read.settings;

  return (
    <>
      {read.isConnected ? (
        <DoNotDisturbSwitch settings={settings} />
      ) : (
        <Notice title="You can’t call yet" tone="pink">
          {read.unavailable?.message ?? 'Choose an account and allow live speech for it.'}
        </Notice>
      )}
      <SettingsForm
        hasCall={read.call !== null}
        key={JSON.stringify({ ...settings, doNotDisturb: null })}
        settings={settings}
        voices={read.voices}
      />
      <AccountControls account="conversation" purpose="call-summary" />
    </>
  );
}
