import { Empty, Loading, Notice, Page, PageHeader, Pressable } from '@heynixie/design-system';
import { useNavigate, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { BackLink } from '../../system/links/back-link.tsx';
import { AccountList } from './account-list.tsx';
import { AccountView } from './account-view.tsx';
import { ConnectDialog } from './connect-dialog.tsx';
import { formatProviderFacts } from './format-provider-facts.ts';
import { ProviderList } from './provider-list.tsx';
import { ProviderView } from './provider-view.tsx';
import { readProvidersSearch } from './read-providers-search.ts';
import { SetupRun } from './setup-run.tsx';
import type { AccountSetup, ModelsRead } from './types.ts';
import { useAccountReads } from './use-account-reads.ts';

// Where the user connects the accounts that run models. The address opens one account or provider,
// and the choices for a new account wait here for its sign-in.
export function ProvidersPage(): ReactNode {
  const navigate = useNavigate();
  const search = readProvidersSearch(useSearch({ strict: false }));
  const read = useAccountReads();
  const models = read.data;
  const [isConnecting, setIsConnecting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [setups, setSetups] = useState<readonly AccountSetup[]>([]);
  const isList = search.account === undefined && search.provider === undefined;
  const account = models?.connections.find((item) => item.connectionID === search.account);
  const openProvider = search.account === undefined ? search.provider : account?.provider;
  const provider = models?.providers.find((item) => item.id === openProvider);
  const title = isList ? 'Model providers' : (account?.label ?? provider?.name);
  const gone = search.account === undefined ? 'Provider gone' : 'Account gone';
  const canConnect = models?.providers.some((item) => item.connect !== 'none') === true;
  const isProviderOpen = search.account === undefined && provider !== undefined;
  const offersConnect = isList ? canConnect : isProviderOpen && provider.connect !== 'none';

  const dropSetup = (setup: AccountSetup) => {
    setSetups((waiting) => waiting.filter((item) => item !== setup));
  };

  return (
    <Page>
      <PageHeader
        actions={
          offersConnect ? (
            <Pressable
              icon="add"
              kind="sky"
              label="Connect"
              onClick={() => {
                setNotice(null);
                setIsConnecting(true);
              }}
              size="medium"
            />
          ) : null
        }
        back={
          isList ? (
            <BackLink label="Models" to="/models" />
          ) : (
            <BackLink label="Model providers" to="/model-providers" />
          )
        }
        facts={isProviderOpen ? formatProviderFacts(provider) : null}
        title={title ?? (models === undefined ? 'Model providers' : gone)}
      />
      {notice === null ? null : <p role="status">{notice}</p>}
      {read.isPending ? <Loading>Loading the accounts…</Loading> : null}
      <ReadProblem read={read}>The accounts did not load.</ReadProblem>
      {models === undefined ? null : (
        <>
          {models.issues.map((issue) => (
            <Notice key={issue} tone="yellow">
              {issue}
            </Notice>
          ))}
          {setups.map((setup) => {
            const owner = models.providers.find((item) => item.id === setup.provider);

            return owner === undefined ? null : (
              <SetupRun
                account={models.connections.find(
                  (item) => item.connectionID === setup.connectionID,
                )}
                key={setup.connectionID}
                onClose={() => {
                  dropSetup(setup);
                }}
                onDone={() => {
                  dropSetup(setup);
                  setNotice(`${setup.label} is connected and set up.`);
                }}
                provider={owner}
                setup={setup}
              />
            );
          })}
          <OpenView
            models={models}
            onDisconnected={(message) => {
              setNotice(message);
              void navigate({ to: '/model-providers', search: {} });
            }}
            search={search}
          />
          {isConnecting ? (
            <ConnectDialog
              models={models}
              onClose={() => {
                setIsConnecting(false);
              }}
              onConnected={(label) => {
                setNotice(`${label} is connected.`);
              }}
              onLater={(setup) => {
                setSetups([...setups, setup]);
              }}
              provider={isProviderOpen ? provider : null}
            />
          ) : null}
        </>
      )}
    </Page>
  );
}

interface OpenViewProps {
  readonly models: ModelsRead;
  readonly search: ReturnType<typeof readProvidersSearch>;
  readonly onDisconnected: (message: string) => void;
}

function OpenView(props: OpenViewProps): ReactNode {
  const models = props.models;
  const search = props.search;

  if (search.account !== undefined) {
    const account = models.connections.find((item) => item.connectionID === search.account);
    const provider = models.providers.find((item) => item.id === account?.provider);

    if (account === undefined) {
      return <Empty>nixie has no such account any more.</Empty>;
    }

    return provider === undefined ? (
      <Empty>This nixie no longer offers {account.provider}, so the account does nothing.</Empty>
    ) : (
      <AccountView
        account={account}
        key={account.connectionID}
        onDisconnected={props.onDisconnected}
        provider={provider}
      />
    );
  }

  if (search.provider !== undefined) {
    const provider = models.providers.find((item) => item.id === search.provider);

    return provider === undefined ? (
      <Empty>This nixie has no such provider any more.</Empty>
    ) : (
      <ProviderView key={provider.id} provider={provider} />
    );
  }

  return (
    <>
      <AccountList models={models} />
      <ProviderList models={models} />
    </>
  );
}
