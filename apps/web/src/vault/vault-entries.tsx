import { ORPCError } from '@orpc/client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { ForgetBackupLine } from '../components/forget-backup-line';
import { useIsHydrated } from '../conversation/use-is-hydrated';
import { describeLockSetupError } from '../lock/describe-lock-setup-error';
import { LockCopyError } from '../lock/lock-copy-error';
import { LockSetupNotice } from '../lock/lock-setup-notice';
import { RecoveryCodeNotice } from '../lock/recovery-code-notice';
import { writeLockKeySetup } from '../lock/write-lock-key-setup';
import { askLockedPasskey } from '../passkey/ask-locked-passkey';
import { askPasskey } from '../passkey/ask-passkey';
import { writeAfterPasskey } from '../place/write-after-passkey';
import { css } from '../styled-system/css';
import type { VaultEntry } from '../types';
import { useNixieClient } from '../utils/use-nixie-client';
import { formatCardSecret } from './format-card-secret';
import { VaultCardBudgetForm } from './vault-card-budget-form';

const backupPollMs = 2000;

// Each entry of the vault with its group and state. A forgotten entry shows no label.
export function VaultEntries(): ReactNode {
  const nixie = useNixieClient();

  // The backup state of the keys that a lock or an unlock destroyed comes with the list, so it
  // outlasts a reload, and the list is read again until the backup is no longer pending.
  const entries = useQuery({
    ...nixie.queryUtils.vault.list.queryOptions(),
    refetchInterval: (query) =>
      query.state.data?.backup?.state === 'pending' ? backupPollMs : false,
  });

  if (entries.isError) {
    return <p role="alert">The vault did not load. Reload to try again.</p>;
  }

  if (!entries.isSuccess) {
    return <p>Reading the vault…</p>;
  }

  return (
    <>
      {entries.data.entries.length === 0 ? (
        <p>The vault holds no entry yet.</p>
      ) : (
        <ul aria-label="Entries">
          {entries.data.entries.map((entry) => (
            <EntryRow entry={entry} key={entry.account} />
          ))}
        </ul>
      )}
      {entries.data.backup === null ? null : <ForgetBackupLine backup={entries.data.backup} />}
    </>
  );
}

interface EntryRowProps {
  readonly entry: VaultEntry;
}

const row = css({
  borderBottomWidth: '1px',
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
  paddingBlock: '3',
});

const meta = css({ color: 'textMuted', fontSize: 'sm' });
const actions = css({ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '2' });

function EntryRow(props: EntryRowProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const isHydrated = useIsHydrated();
  const entry = props.entry;
  const isForgotten = entry.state === 'forgotten';
  const isCard = entry.kind === 'card';
  const [revealed, setRevealed] = useState<string | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const [group, setGroup] = useState(entry.group);
  const groups = useQuery(nixie.queryUtils.vault.groups.list.queryOptions());

  // A reveal always asks for a fresh tap, whatever window is open. The password stays in this
  // component's state and never in the query cache, and Hide drops it.
  const reveal = useMutation({
    mutationFn: async () => {
      const tap = await askLockedPasskey(nixie.client, {
        kind: 'locked_answer',
        account: entry.account,
        op: 'reveal',
      });

      const result = await nixie.client.vault.reveal({ account: entry.account, ...tap });

      const shown = 'password' in result ? result.password : formatCardSecret(result);

      setRevealed(shown);
    },
  });

  // A lock takes no passkey. The first lock in a vault is the one exception: the vault has no lock
  // key yet, so one tap makes it, and the page shows the recovery code that comes with it once. The
  // code stays in this component's state alone, and never in the mutation or the query cache.
  const lock = useMutation({
    mutationFn: async () => {
      try {
        await nixie.client.vault.lock({ account: entry.account });
      } catch (error) {
        if (!(error instanceof ORPCError && error.code === 'NO_LOCK_KEY')) {
          throw error;
        }

        const made = await writeLockKeySetup(nixie.client);

        setRecoveryCode(made);

        await nixie.client.vault.lock({ account: entry.account });
      }

      setRevealed(null);
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: nixie.queryUtils.vault.key() }),
        queryClient.invalidateQueries({ queryKey: nixie.queryUtils.passkeys.key() }),
      ]),
  });

  // An unlock takes one tap. What the tap opened goes out with the request and is dropped when it
  // returns.
  const unlock = useMutation({
    mutationFn: async () => {
      const tap = await askLockedPasskey(nixie.client, {
        kind: 'locked_answer',
        account: entry.account,
        op: 'unlock',
      });

      await nixie.client.vault.unlock({ account: entry.account, ...tap });

      setRevealed(null);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: nixie.queryUtils.vault.key() }),
  });

  // A forget of a locked entry always takes a tap for that entry, because nothing brings an erased
  // secret back. Any other forget asks only when no earlier tap covers it.
  const forget = useMutation({
    mutationFn: async () => {
      if (entry.isLocked) {
        const passkey = await askPasskey(nixie.client, {
          kind: 'locked_answer',
          account: entry.account,
          op: 'forget',
        });

        return nixie.client.vault.forget({ account: entry.account, passkey });
      }

      return writeAfterPasskey(
        nixie.client,
        { kind: 'vault_write', request: { op: 'forget', account: entry.account } },
        (passkey) =>
          nixie.client.vault.forget({
            account: entry.account,
            ...(passkey === undefined ? {} : { passkey }),
          }),
      );
    },
    onSuccess: () => {
      setIsConfirming(false);
      setRevealed(null);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: nixie.queryUtils.vault.key() }),
  });

  // The mutation reads the fields when it sends, so no password sits in the mutation cache.
  const save = useMutation({
    mutationFn: async () => {
      const password = passwordInput.current?.value ?? '';

      const fields = {
        account: entry.account,
        ...(group === entry.group ? {} : { group }),
        ...(password === '' ? {} : { secret: { password } }),
      };

      // a new password on a locked entry takes a tap from a passkey that opens the entry
      if (entry.isLocked && password !== '') {
        const tap = await askLockedPasskey(nixie.client, {
          kind: 'locked_answer',
          account: entry.account,
          op: 'update',
          fields,
        });

        return nixie.client.vault.update({ ...fields, ...tap });
      }

      return writeAfterPasskey(
        nixie.client,
        { kind: 'vault_write', request: { op: 'update', fields } },
        (passkey) =>
          nixie.client.vault.update({ ...fields, ...(passkey === undefined ? {} : { passkey }) }),
      );
    },
    onSuccess: () => {
      if (passwordInput.current !== null) {
        passwordInput.current.value = '';
      }

      setRevealed(null);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: nixie.queryUtils.vault.key() }),
  });

  const error = reveal.error ?? forget.error ?? save.error ?? lock.error ?? unlock.error;

  return (
    <li aria-label={entry.label ?? `Forgotten entry ${entry.account}`} className={row}>
      <strong>{entry.label ?? 'Forgotten entry'}</strong>
      <span className={meta}>
        {isForgotten ? 'Forgotten' : `Group ${entry.group}`}
        {entry.isLocked ? ' · Locked' : ''}
        {entry.state === 'pending' ? ' · Pending, no sign-in yet' : ''}
        {isCard ? describeCard(entry) : ` · ${entry.origins.join(', ')}`}
        {entry.username === null ? '' : ` · ${entry.username}`}
      </span>
      {isForgotten ? null : (
        <div className={actions}>
          {revealed === null ? (
            <button
              disabled={!isHydrated || reveal.isPending}
              onClick={() => {
                reveal.mutate();
              }}
              type="button"
            >
              {isCard ? 'Reveal card' : 'Reveal password'}
            </button>
          ) : (
            <>
              <output aria-label={isCard ? 'Card' : 'Password'}>{revealed}</output>
              <button
                onClick={() => {
                  setRevealed(null);
                }}
                type="button"
              >
                {isCard ? 'Hide card' : 'Hide password'}
              </button>
            </>
          )}
          {entry.isLocked ? (
            <button
              disabled={!isHydrated || unlock.isPending}
              onClick={() => {
                unlock.mutate();
              }}
              type="button"
            >
              Unlock
            </button>
          ) : (
            <button
              disabled={!isHydrated || lock.isPending}
              onClick={() => {
                lock.mutate();
              }}
              type="button"
            >
              Lock
            </button>
          )}
          {isConfirming ? (
            <button
              disabled={!isHydrated || forget.isPending}
              onClick={() => {
                forget.mutate();
              }}
              type="button"
            >
              Confirm forget
            </button>
          ) : (
            <button
              disabled={!isHydrated}
              onClick={() => {
                setIsConfirming(true);
              }}
              type="button"
            >
              Forget
            </button>
          )}
        </div>
      )}
      {isForgotten ? null : (
        <form
          aria-label={`Change ${entry.label ?? entry.account}`}
          className={actions}
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate();
          }}
        >
          <select
            aria-label="Group"
            onChange={(event) => {
              setGroup(event.target.value);
            }}
            value={group}
          >
            {(groups.data?.groups ?? []).map((option) => (
              <option key={option.shortID} value={option.name}>
                {option.name}
              </option>
            ))}
          </select>
          {isCard ? null : (
            <input
              aria-label="New password"
              autoComplete="new-password"
              ref={passwordInput}
              type="password"
            />
          )}
          <button disabled={!isHydrated || save.isPending} type="submit">
            Save changes
          </button>
        </form>
      )}
      {isCard && !isForgotten ? <VaultCardBudgetForm entry={entry} /> : null}
      {recoveryCode === null ? null : (
        <RecoveryCodeNotice
          code={recoveryCode}
          onDone={() => {
            setRecoveryCode(null);
          }}
          reason="This was the first lock in your vault, so nixie made the vault lock key and asked for one tap to give that passkey a copy. Locking asks for no tap from now on."
        />
      )}
      {error === null || error instanceof LockCopyError ? null : (
        <p role="alert">{describeLockSetupError(error)}</p>
      )}
      {error instanceof LockCopyError ? (
        <LockSetupNotice credentialID={error.credentialID} reason={error.reason} />
      ) : null}
    </li>
  );
}

// A card shows its billing currency and its monthly budget, and never its number
function describeCard(entry: VaultEntry): string {
  const currency = entry.currency === null ? '' : ` · ${entry.currency}`;
  const budget = entry.monthlyBudget === null ? '' : ` · Monthly budget ${entry.monthlyBudget} USD`;

  return ` · Card${currency}${budget}`;
}
