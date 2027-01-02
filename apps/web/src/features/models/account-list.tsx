import { Badge, Empty, List, Row, Section } from '@heynixie/design-system';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { collectShownConnections } from './collect-shown-connections.ts';
import { nameCredential } from './name-credential.ts';
import { namePurpose } from './name-purpose.ts';
import { pickAccountBadge } from './pick-account-badge.ts';
import { toSentenceCase } from './to-sentence-case.ts';
import type { ModelsRead, ShownConnection, ShownProvider } from './types.ts';

interface AccountListProps {
  readonly models: Pick<ModelsRead, 'connections' | 'providers'>;
}

// The accounts, each a link to its own view.
export function AccountList(props: AccountListProps): ReactNode {
  const models = props.models;

  return (
    <Section title="Accounts">
      {models.connections.length === 0 ? (
        <Empty>No accounts yet.</Empty>
      ) : (
        <List aria-label="Accounts">
          {collectShownConnections(models.connections).map((account) => (
            <AccountRow
              account={account}
              key={account.connectionID}
              provider={models.providers.find((item) => item.id === account.provider)}
            />
          ))}
        </List>
      )}
    </Section>
  );
}

interface AccountRowProps {
  readonly account: ShownConnection;
  readonly provider: ShownProvider | undefined;
}

function AccountRow(props: AccountRowProps): ReactNode {
  const account = props.account;
  const provider = props.provider;
  const method = provider === undefined ? null : toSentenceCase(nameCredential(provider));
  const badge = pickAccountBadge(account, method ?? 'Key');

  const facts = [
    provider?.name ?? `${account.provider}, which this nixie no longer offers`,
    method,
    account.lastDay === null ? null : `Expires ${account.lastDay}`,
  ].filter((fact) => fact !== null);

  return (
    <Row
      aria-label={account.label}
      facts={
        <>
          <p>{facts.join(' · ')}</p>
          <p>{account.permissions.map((use) => namePurpose(use)).join(', ') || 'No uses on'}</p>
        </>
      }
      linkArea="row"
      mark={badge === null ? null : <Badge tone={badge.tone}>{badge.text}</Badge>}
      title={
        <Link search={{ account: account.connectionID }} to="/model-providers">
          {account.label}
        </Link>
      }
      titleLevel={3}
    />
  );
}
