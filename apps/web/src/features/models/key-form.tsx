import type { ReactNode } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { TickBox } from '../../system/design/tick-box/tick-box.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { fieldStyles } from './field-styles.ts';
import { namePurpose } from './name-purpose.ts';
import { PendingSetup } from './pending-setup.tsx';
import { SetupFields } from './setup-fields.tsx';
import type { AccountSetup, SetupDraft, ShownConnection, ShownProvider } from './types.ts';
import { useAccountRefresh } from './use-account-refresh.ts';

interface KeyFormProps {
  readonly provider: ShownProvider;
  readonly account?: ShownConnection;
  readonly accounts?: readonly ShownConnection[];
}

const empty: SetupDraft = { allowed: [], choices: {}, profile: '' };

// A new connection never changes an existing one. Rotation names the revision the owner saw.
export function KeyForm(props: KeyFormProps): ReactNode {
  const provider = props.provider;
  const account = props.account;
  const accounts = props.accounts;
  const refresh = useAccountRefresh();
  const trigger = useRef<HTMLButtonElement>(null);
  const [form, setForm] = useState<'initial' | 'open' | 'closed'>('initial');
  const [label, setLabel] = useState('');
  const [lastDay, setLastDay] = useState('');
  const [draft, setDraft] = useState(empty);
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const [setup, setSetup] = useState<AccountSetup | null>(null);
  const pasted = provider.connect === 'paste';
  const basis = JSON.stringify([account?.revision, account?.permissions, account?.choices]);
  const isConfirmed = confirmed === basis;

  useLayoutEffect(() => {
    if (form === 'closed' && document.activeElement === document.body) {
      trigger.current?.focus();
    }
  }, [form]);

  const close = () => {
    setForm('closed');
    setLabel('');
    setLastDay('');
    setConfirmed(null);
    setDraft(empty);
  };

  const operation = account === undefined ? 'models.connect' : 'models.replace';

  const connect = useSecretSave(operation, account ?? provider, {
    onSaved: (saved, result) => {
      if ('label' in saved && result.kind === 'ran' && result.value !== null) {
        setSetup({ ...draft, label: saved.label, ...result.value });
      }

      close();
    },
    refresh,
  });

  const replace = pasted ? 'Replace the key' : 'Sign in again';
  const action = account === undefined ? 'Connect' : replace;
  const submit = pasted ? 'Save the key' : 'Get a code';
  const failed = pasted ? 'The key was not saved.' : 'The sign-in did not start.';
  const pendingAccount = accounts?.find((item) => item.connectionID === setup?.connectionID);

  if (form !== 'open') {
    return (
      <>
        {setup === null ? null : (
          <PendingSetup
            key={setup.connectionID}
            setup={setup}
            provider={provider}
            account={pendingAccount}
            onClose={() => {
              setSetup(null);
            }}
          />
        )}
        <Pressable
          aria-description={account?.label ?? provider.name}
          ref={trigger}
          kind={account === undefined ? 'pink' : 'plain'}
          size="small"
          label={action}
          onClick={() => {
            setSetup(null);
            setForm('open');
          }}
        />
      </>
    );
  }

  const cancel = () => {
    close();

    connect.drop();
  };

  return (
    <form
      aria-label={`${action} ${account?.label ?? provider.name}`}
      className={pageStyles.stack}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !connect.isPending) {
          event.stopPropagation();

          cancel();
        }
      }}
      onSubmit={(event) => {
        event.preventDefault();

        if (connect.isPending) {
          return;
        }

        const credential = pasted
          ? { key: connect.secret.trim(), ...(lastDay === '' ? {} : { lastDay }) }
          : {};

        if (account === undefined) {
          connect.mutate({ provider: provider.id, label: label.trim(), ...credential });
        } else if (isConfirmed) {
          connect.mutate({
            connectionID: account.connectionID,
            expectedRevision: account.revision,
            sameAccount: true,
            ...credential,
          });
        }
      }}
    >
      {account === undefined ? (
        <TextField
          autoFocus
          required
          label="Account name"
          maxLength={120}
          disabled={connect.isPending}
          placeholder="Studio"
          value={label}
          onChange={(event) => {
            setLabel(event.target.value);
          }}
        />
      ) : (
        <>
          <p>
            All permitted uses and approved requests waiting to run will use the new sign-in for{' '}
            {account.label}. Pending approvals for this account will close. To change billing
            accounts, connect a new account.
          </p>
          <p className={pageStyles.muted}>
            Permitted uses ·{' '}
            {account.permissions.map((purpose) => namePurpose(purpose)).join(', ') || 'None'}
          </p>
          <label className={pageStyles.actions}>
            <TickBox
              autoFocus
              label="This is the same account"
              disabled={connect.isPending}
              isTicked={isConfirmed}
              onTick={(checked) => {
                const approved = checked ? basis : null;

                setConfirmed(approved);
              }}
            />
            This is the same account
          </label>
        </>
      )}
      {pasted ? (
        <>
          {provider.asks === null ? null : <p>{provider.asks}</p>}
          <div className={fieldStyles.pair}>
            <TextField
              label="Key"
              disabled={connect.isPending}
              placeholder="Paste your key or token"
              autoComplete="off"
              onChange={(event) => {
                connect.setSecret(event.target.value);
              }}
              type="password"
              value={connect.secret}
            />
            <TextField
              label="Last day it works, if it has one"
              disabled={connect.isPending}
              type="date"
              onChange={(event) => {
                setLastDay(event.target.value);
              }}
              value={lastDay}
            />
          </div>
          {provider.isPlainHTTP ? (
            <p role="note">Anyone on your network can read this key.</p>
          ) : null}
        </>
      ) : null}
      {account === undefined ? (
        <fieldset disabled={connect.isPending} className={pageStyles.stack}>
          <SetupFields provider={provider} draft={draft} onDraft={setDraft} />
        </fieldset>
      ) : null}
      <div className={pageStyles.actions}>
        <Pressable
          size="medium"
          kind="pink"
          disabled={
            connect.isPending ||
            (pasted && connect.secret.trim() === '') ||
            (account === undefined ? label.trim() === '' : !isConfirmed)
          }
          type="submit"
          label={connect.isPending ? 'Connecting…' : submit}
        />
        <Pressable
          size="medium"
          kind="plain"
          disabled={connect.isPending}
          onClick={cancel}
          label="Cancel"
        />
      </div>
      <PressWait press={connect.press} />
      {connect.error === null ? null : (
        <p role="alert">{describePressError(failed, connect.error)}</p>
      )}
    </form>
  );
}
