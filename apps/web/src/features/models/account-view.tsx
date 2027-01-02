import {
  Badge,
  CopyValue,
  Disclosure,
  FactList,
  Inline,
  List,
  Notice,
  Pressable,
  Row,
  Section,
  Stack,
} from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { InlineLink } from '../../system/links/inline-link.ts';
import { AccountUse } from './account-use.tsx';
import { CodeSignIn } from './code-sign-in.tsx';
import { DisconnectDialog } from './disconnect-dialog.tsx';
import { formatChoicePrice } from './format-choice-price.ts';
import { nameCredential } from './name-credential.ts';
import { namePurpose } from './name-purpose.ts';
import { ReplaceDialog } from './replace-dialog.tsx';
import { toSentenceCase } from './to-sentence-case.ts';
import type { ShownConnection, ShownProvider } from './types.ts';

interface AccountViewProps {
  readonly account: ShownConnection;
  readonly provider: ShownProvider;
  readonly onDisconnected: (message: string) => void;
}

// One account: what it may do, what runs on it, and how to replace or remove it.
export function AccountView(props: AccountViewProps): ReactNode {
  const account = props.account;
  const provider = props.provider;
  const [open, setOpen] = useState<'replace' | 'disconnect' | null>(null);
  const credential = nameCredential(provider);
  const isWaiting = account.signIn?.state === 'waiting';

  const close = () => {
    setOpen(null);
  };

  const facts = [
    {
      label: 'Provider',
      value: (
        <InlineLink search={{ provider: provider.id }} to="/model-providers">
          {provider.name}
        </InlineLink>
      ),
    },
    { label: 'Signed in as', value: account.account },
    { label: toSentenceCase(credential), value: account.fingerprint },
    { label: 'Expires', value: account.lastDay },
  ].filter((fact) => fact.value !== null);

  return (
    <>
      <AccountProblems account={account} provider={provider} />
      {isWaiting ? (
        <CodeSignIn account={account} connectionID={account.connectionID} provider={provider} />
      ) : null}
      <FactList facts={facts} />
      <Section title="Uses">
        <div>
          {provider.purposes.map((use) => (
            <AccountUse account={account} key={use.id} label={namePurpose(use.id)} use={use} />
          ))}
        </div>
      </Section>
      {account.choices.length === 0 ? null : (
        <Section title="Runs on it">
          <List aria-label="Runs on it" density="compact">
            {account.choices.map((choice) => (
              <Row
                facts={`${choice.model} · ${formatChoicePrice(choice, provider.models)}`}
                key={JSON.stringify([choice.purpose, choice.name])}
                mark={
                  account.permissions.includes(choice.purpose) ? null : (
                    <Badge tone="yellow">{namePurpose(choice.purpose)} off</Badge>
                  )
                }
                title={choice.name}
              />
            ))}
          </List>
        </Section>
      )}
      <Inline>
        {isWaiting ? null : (
          <Pressable
            kind="plain"
            label={provider.connect === 'paste' ? `Replace the ${credential}` : 'Sign in again'}
            onClick={() => {
              setOpen('replace');
            }}
            size="medium"
          />
        )}
        <Pressable
          kind="pink"
          label="Disconnect"
          onClick={() => {
            setOpen('disconnect');
          }}
          size="medium"
        />
      </Inline>
      <Disclosure label="Details">
        <CopyValue label="Account ID" value={account.connectionID} />
      </Disclosure>
      {open === 'replace' ? (
        <ReplaceDialog account={account} onClose={close} provider={provider} />
      ) : null}
      {open === 'disconnect' ? (
        <DisconnectDialog
          account={account}
          onClose={close}
          onDisconnected={() => {
            props.onDisconnected(`${account.label} is disconnected.`);
          }}
        />
      ) : null}
    </>
  );
}

// What keeps the account from working, and a model list that nixie could not read again.
function AccountProblems(props: Pick<AccountViewProps, 'account' | 'provider'>): ReactNode {
  const account = props.account;
  const provider = props.provider;
  const signIn = account.signIn;
  const stale = account.catalogues.filter((catalogue) => catalogue.isStale);

  if (signIn?.state !== 'failed' && account.state !== 'ended' && account.state !== 'key-refused') {
    return stale.length === 0 ? null : <StaleLists catalogues={stale} />;
  }

  return (
    <Stack gap="tight">
      {account.state === 'ended' ? (
        <Notice tone="pink">The sign-in ended. Nothing runs on this account.</Notice>
      ) : null}
      {account.state === 'key-refused' ? (
        <Notice tone="pink">
          {provider.name} refused this {nameCredential(provider)}. Nothing runs on this account.
        </Notice>
      ) : null}
      {signIn?.state === 'failed' ? (
        <div role="alert">
          <Notice tone="pink">The sign-in did not finish. {signIn.reason}</Notice>
        </div>
      ) : null}
      <StaleLists catalogues={stale} />
    </Stack>
  );
}

interface StaleListsProps {
  readonly catalogues: ShownConnection['catalogues'];
}

function StaleLists(props: StaleListsProps): ReactNode {
  return props.catalogues.map((catalogue) => (
    <Notice key={catalogue.purpose} tone="yellow">
      {catalogue.models.length === 0
        ? `nixie could not read the model list for ${namePurpose(catalogue.purpose).toLowerCase()}, so it uses the built-in one. It tries again daily.`
        : `nixie could not read the newest model list for ${namePurpose(catalogue.purpose).toLowerCase()}, so it uses the last one. It tries again daily.`}
    </Notice>
  ));
}
