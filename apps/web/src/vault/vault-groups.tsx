import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { useIsHydrated } from '../conversation/use-is-hydrated';
import { writeAfterPasskey } from '../place/write-after-passkey';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client';
import { describeVaultError } from './describe-vault-error';

const row = css({
  alignItems: 'center',
  borderBottomWidth: '1px',
  display: 'flex',
  gap: '3',
  paddingBlock: '2',
});

interface GroupChange {
  readonly op: 'add' | 'remove' | 'set_default';
  readonly name: string;
}

// The groups of the vault: each has a name, shows how many entries sit in it, and rules match it.
// The default group takes a sign-up that names none, and cannot be removed.
export function VaultGroups(): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const isHydrated = useIsHydrated();
  const groups = useQuery(nixie.queryUtils.vault.groups.list.queryOptions());
  const [name, setName] = useState('');

  const change = useMutation({
    mutationFn: (request: GroupChange) => runGroupChange(nixie.client, request),
    onSuccess: () => {
      setName('');
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: nixie.queryUtils.vault.key() }),
  });

  if (groups.isError) {
    return <p role="alert">The groups did not load. Reload to try again.</p>;
  }

  if (!groups.isSuccess) {
    return <p>Reading the groups…</p>;
  }

  return (
    <section aria-labelledby="vault-groups-heading">
      <h2 id="vault-groups-heading" className={css({ fontSize: 'lg', fontWeight: 'semibold' })}>
        Groups
      </h2>
      <ul aria-label="Groups">
        {groups.data.groups.map((group) => (
          <li key={group.shortID} aria-label={group.name} className={row}>
            <strong>{group.name}</strong>
            <span>
              {group.isDefault ? 'Default · ' : ''}
              {group.entries} {group.entries === 1 ? 'entry' : 'entries'}
            </span>
            {group.isDefault ? null : (
              <>
                <button
                  disabled={!isHydrated || change.isPending}
                  onClick={() => {
                    change.mutate({ op: 'set_default', name: group.name });
                  }}
                  type="button"
                >
                  Make default
                </button>
                <button
                  disabled={!isHydrated || change.isPending}
                  onClick={() => {
                    change.mutate({ op: 'remove', name: group.name });
                  }}
                  type="button"
                >
                  Remove
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      <form
        aria-label="Add a group"
        className={css({ display: 'flex', gap: '2', paddingBlock: '2' })}
        onSubmit={(event) => {
          event.preventDefault();

          if (name !== '') {
            change.mutate({ op: 'add', name });
          }
        }}
      >
        <input
          aria-label="Name of the new group"
          disabled={!isHydrated || change.isPending}
          onChange={(event) => {
            setName(event.target.value);
          }}
          value={name}
        />
        <button disabled={!isHydrated || change.isPending || name === ''} type="submit">
          Add group
        </button>
      </form>
      {change.isError ? <p role="alert">{describeVaultError(change.error)}</p> : null}
    </section>
  );
}

type Client = ReturnType<typeof useNixieClient>['client'];

function runGroupChange(client: Client, change: GroupChange): Promise<unknown> {
  if (change.op === 'add') {
    return writeAfterPasskey(
      client,
      { kind: 'vault_write', request: { op: 'group_add', name: change.name } },
      (passkey) => client.vault.groups.add({ name: change.name, ...withPasskey(passkey) }),
    );
  }

  if (change.op === 'remove') {
    return writeAfterPasskey(
      client,
      { kind: 'vault_write', request: { op: 'group_remove', name: change.name } },
      (passkey) => client.vault.groups.remove({ name: change.name, ...withPasskey(passkey) }),
    );
  }

  return writeAfterPasskey(
    client,
    { kind: 'vault_write', request: { op: 'group_set_default', name: change.name } },
    (passkey) => client.vault.groups.setDefault({ name: change.name, ...withPasskey(passkey) }),
  );
}

function withPasskey<Assertion>(passkey: Assertion | undefined): { passkey?: Assertion } {
  return passkey === undefined ? {} : { passkey };
}
