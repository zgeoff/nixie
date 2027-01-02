import { Loading, Notice, Page, PageHeader, Pressable, Section } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { AccountList } from './account-list.tsx';
import { ClientSection } from './client-section.tsx';
import { ConnectAccount } from './connect-account.tsx';
import { SetupSteps } from './setup-steps.tsx';
import type { GoogleSetup } from './types.ts';

export function GooglePage(): ReactNode {
  const nixie = useNixieClient();
  const setup = useQuery(buildOperationQuery(nixie, 'google.read-setup', {}));
  const listed = useQuery(buildOperationQuery(nixie, 'google.list-accounts', {}));
  const hasNoAddress = setup.data?.returnURL === null;
  const [editing, setEditing] = useState<GoogleSetup | null>(null);
  const shown = editing ?? setup.data;

  const canSignIn =
    editing === null &&
    typeof setup.data?.clientID === 'string' &&
    typeof setup.data.returnURL === 'string';

  return (
    <Page>
      <PageHeader
        facts="Connect a Google account, and the assistant can work in its Gmail, Calendar and Drive."
        title="Google"
      />
      {hasNoAddress ? (
        <div role="alert">
          <Notice title="Set your web address before signing in" tone="pink">
            Google needs a return address. Set <code>NIXIE_ORIGIN</code> to the HTTPS address you
            use to open nixie, then restart nixie and reload this page.
          </Notice>
        </div>
      ) : null}
      {shown?.clientID === null ? (
        <Section
          actions={
            <Pressable
              size="small"
              kind="plain"
              label="I have a client"
              onClick={() => {
                document.querySelector<HTMLInputElement>('#google-client-id')?.focus();
              }}
            />
          }
          title="Set up your Google client"
        >
          <SetupSteps setup={shown} />
        </Section>
      ) : null}
      <Section title="Your accounts">
        {typeof shown?.clientID === 'string' ? <ConnectAccount canSignIn={canSignIn} /> : null}
        {listed.isPending ? <Loading>Loading the accounts…</Loading> : null}
        <ReadProblem read={listed}>The accounts did not load.</ReadProblem>
        {listed.data === undefined ? null : (
          <AccountList listed={listed.data} canSignIn={canSignIn} />
        )}
      </Section>
      {setup.isPending ? <Loading>Loading the setup…</Loading> : null}
      <ReadProblem read={setup}>The setup did not load.</ReadProblem>
      {typeof shown?.clientID === 'string' ? (
        <ClientSection
          key={shown.clientID}
          isEditing={editing !== null}
          onEdit={setEditing}
          isClientInUse={(listed.data?.accounts.length ?? 0) > 0}
          clientID={setup.data?.clientID ?? null}
          setup={shown}
        />
      ) : null}
    </Page>
  );
}
