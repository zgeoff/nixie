import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { css } from '../../styled-system/css';
import { SlippedCard } from '../../system/design/slipped-card/slipped-card.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { CodeSignIn } from './code-sign-in.tsx';
import { collectShownConnections } from './collect-shown-connections.ts';
import { DisconnectControl } from './disconnect-control.tsx';
import { formatPrices } from './format-prices.ts';
import { formatProviderState } from './format-provider-state.ts';
import { KeyForm } from './key-form.tsx';
import { namePurpose } from './name-purpose.ts';
import { PermissionControl } from './permission-control.tsx';
import type { ModelsRead, ShownConnection, ShownProvider } from './types.ts';

interface AccountListProps {
  readonly models: ModelsRead;
  readonly purposes?: readonly string[] | undefined;
}

export function AccountList(props: AccountListProps): ReactNode {
  const models = props.models;
  const purposes = props.purposes;
  const [notice, setNotice] = useState<string | null>(null);
  const shown = collectShownConnections(models.connections);
  const heading = useId();

  return (
    <section aria-labelledby={heading} className={pageStyles.stack}>
      <h2 className={pageStyles.subheading} id={heading}>
        Accounts
      </h2>
      {notice === null ? null : <p role="status">{notice}</p>}
      {shown.map((account) => {
        const provider = models.providers.find((item) => item.id === account.provider);

        if (
          purposes !== undefined &&
          provider?.purposes.some((use) => purposes.includes(use.id)) !== true
        ) {
          return null;
        }

        return provider === undefined ? (
          <p key={account.connectionID}>
            {account.label} · {account.provider} is unavailable. Choose another account.
          </p>
        ) : (
          <AccountRow
            key={account.connectionID}
            account={account}
            provider={provider}
            purposes={purposes}
            onDisconnected={setNotice}
          />
        );
      })}
    </section>
  );
}

interface AccountRowProps {
  readonly account: ShownConnection;
  readonly provider: ShownProvider;
  readonly purposes: readonly string[] | undefined;
  readonly onDisconnected: (message: string) => void;
}

const panel = css({
  padding: '4',
  _phone: { padding: '3' },
  minWidth: '0',
  overflowWrap: 'anywhere',
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr)',
  gap: '2',
});

const lamp = css({
  display: 'inline-block',
  marginRight: '2',
  width: '16px',
  height: '11px',
  borderRadius: '5px',
  borderWidth: '1.5px',
  borderColor: 'border.block',
  backgroundColor: 'bright.pink',
  '&[data-state=connected]': { backgroundColor: 'bright.sky' },
});

function AccountRow(props: AccountRowProps): ReactNode {
  const account = props.account;
  const provider = props.provider;
  const purposes = props.purposes;
  const onDisconnected = props.onDisconnected;
  const method = { paste: 'API key', code: 'Code sign-in', none: 'Local' }[provider.connect];
  const heading = useId();

  return (
    <SlippedCard variant="panel">
      <section className={panel} aria-labelledby={heading}>
        <div className={pageStyles.rowHeader}>
          <h3 className={css({ textStyle: 'panelTitle' })} id={heading}>
            <span aria-hidden="true" className={lamp} data-state={account.state} />
            {account.label}
          </h3>
          <span>
            {provider.name} · {method}
          </span>
        </div>
        <p className={pageStyles.muted}>
          {formatProviderState({ ...account, connect: provider.connect })}
        </p>
        {account.signIn?.state === 'failed' ? (
          <p role="alert">The sign-in did not finish. {account.signIn.reason}</p>
        ) : null}
        {account.signIn?.state === 'waiting' ? (
          <CodeSignIn provider={provider} account={account} />
        ) : null}
        {account.catalogues
          .filter((item) => item.isStale)
          .map((item) => (
            <p key={item.purpose} role="alert">
              {item.models.length === 0
                ? 'The first refresh failed. Using the built-in list.'
                : `Using the last list for ${namePurpose(item.purpose).toLowerCase()}.`}{' '}
              Check this account before the next daily refresh.
            </p>
          ))}
        {account.choices.map((choice) => {
          const model = provider.models.find((item) => item.id === choice.model);

          const prices =
            choice.rates.length === 0
              ? formatPrices(model?.prices ?? null)
              : choice.rates
                  .map(
                    (rate) =>
                      `${rate.dollars === null ? 'Unknown' : `$${String(rate.dollars)}`} per ${rate.unit}`,
                  )
                  .join(' · ');

          return (
            <div key={JSON.stringify([choice.purpose, choice.name])}>
              <strong>{choice.name}</strong> · {choice.model}{' '}
              {account.permissions.includes(choice.purpose) ? null : '· Permission off'}
              <p className={pageStyles.muted}>{prices}</p>
            </div>
          );
        })}
        {provider.purposes
          .filter((use) => purposes === undefined || purposes.includes(use.id))
          .map((use) => (
            <PermissionControl key={use.id} account={account} use={use} />
          ))}
        {provider.connect === 'none' ? null : (
          <div
            className={css({
              display: 'flex',
              gap: '2',
              flexWrap: 'wrap',
              '& > form': { width: 'full' },
            })}
          >
            {account.signIn?.state === 'waiting' ? null : (
              <KeyForm account={account} provider={provider} />
            )}
            <DisconnectControl
              account={account}
              provider={provider}
              onDisconnected={onDisconnected}
            />
          </div>
        )}
      </section>
    </SlippedCard>
  );
}
