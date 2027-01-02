import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Ground } from '../../system/design/ground/ground.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SlippedCard } from '../../system/design/slipped-card/slipped-card.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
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
    <main className={pageStyles.page}>
      <header>
        <h1 className={pageStyles.heading}>Google</h1>
        <p className={pageStyles.muted}>
          Connect a Google account, and the assistant can work in its Gmail, Calendar and Drive.
        </p>
      </header>
      {hasNoAddress ? (
        <div className={css({ paddingInlineEnd: 'slipX', paddingBottom: 'slipY' })}>
          <SlippedCard variant="panel" role="alert">
            <div className={css({ padding: '4', display: 'grid', gap: '2' })}>
              <h2 className={css({ textStyle: 'panelTitle' })}>
                Set your web address before signing in
              </h2>
              <p>
                Google needs a return address. Set <code>NIXIE_ORIGIN</code> to the HTTPS address
                you use to open nixie, then restart nixie and reload this page.
              </p>
            </div>
          </SlippedCard>
        </div>
      ) : null}
      {shown?.clientID === null ? (
        <section className={pageStyles.stack}>
          <div className={pageStyles.rowHeader}>
            <h2 className={pageStyles.subheading}>Set up your Google client</h2>
            <Pressable
              size="small"
              kind="plain"
              label="I have a client"
              onClick={() => {
                document.querySelector<HTMLInputElement>('#google-client-id')?.focus();
              }}
            />
          </div>
          <SetupSteps setup={shown} />
        </section>
      ) : null}
      {typeof shown?.clientID === 'string' ? (
        <ConnectAccount canSignIn={canSignIn} isEditing={editing !== null} />
      ) : null}
      <div>
        <h2 className={pageStyles.subheading}>Your accounts</h2>
        <Ground />
      </div>
      {listed.isPending ? <p className={pageStyles.muted}>Loading the accounts…</p> : null}
      {listed.isError ? (
        <p role="alert">
          The accounts did not load. {describeRequestError(listed.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void listed.refetch();
            }}
            type="button"
          >
            Load them again
          </button>
        </p>
      ) : null}
      {listed.data === undefined ? null : (
        <AccountList listed={listed.data} canSignIn={canSignIn} />
      )}
      {setup.isPending ? <p className={pageStyles.muted}>Loading the setup…</p> : null}
      {setup.isError ? (
        <p role="alert">
          The setup did not load. {describeRequestError(setup.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void setup.refetch();
            }}
            type="button"
          >
            Load it again
          </button>
        </p>
      ) : null}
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
    </main>
  );
}
