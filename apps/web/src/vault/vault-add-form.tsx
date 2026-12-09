import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useRef } from 'react';
import { useIsHydrated } from '../conversation/use-is-hydrated';
import { writeAfterPasskey } from '../place/write-after-passkey';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client';
import { describeVaultError } from './describe-vault-error';

const form = css({ display: 'flex', flexDirection: 'column', gap: '2', maxWidth: 'md' });

// Adds a password entry. The label, the origin, the username and the password go to the server, and
// the password and the label never come back through a list: the page shows the label alone.
export function VaultAddForm(): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const isHydrated = useIsHydrated();
  const groups = useQuery(nixie.queryUtils.vault.groups.list.queryOptions());
  const formElement = useRef<HTMLFormElement>(null);

  // The mutation takes no variables and reads the fields when it sends, because the mutation cache
  // keeps each mutation's variables for minutes after it ends.
  const add = useMutation({
    mutationFn: () => {
      const fields = readFields(formElement.current);

      return writeAfterPasskey(
        nixie.client,
        { kind: 'vault_write', request: { op: 'add', fields } },
        (passkey) =>
          nixie.client.vault.add({ ...fields, ...(passkey === undefined ? {} : { passkey }) }),
      );
    },
    onSuccess: () => {
      formElement.current?.reset();
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: nixie.queryUtils.vault.key() }),
  });

  return (
    <form
      aria-label="Add an entry"
      className={form}
      onSubmit={(event) => {
        event.preventDefault();
        add.mutate();
      }}
      ref={formElement}
    >
      <label>
        Label
        <input autoComplete="off" name="label" required />
      </label>
      <label>
        Site, such as https://forum.example.org
        <input autoComplete="off" inputMode="url" name="origin" required />
      </label>
      <label>
        Username
        <input autoComplete="off" name="username" />
      </label>
      <label>
        Password
        <input autoComplete="new-password" name="password" required type="password" />
      </label>
      <label>
        Group
        <select name="group">
          <option value="">The default group</option>
          {(groups.data?.groups ?? []).map((group) => (
            <option key={group.shortID} value={group.name}>
              {group.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        <input name="isAssistantOwned" type="checkbox" /> The assistant made this account
      </label>
      <button disabled={!isHydrated || add.isPending} type="submit">
        Add entry
      </button>
      {add.isError ? <p role="alert">{describeVaultError(add.error)}</p> : null}
      {add.isSuccess ? <p role="status">The entry is added.</p> : null}
      {add.data?.warning === undefined ? null : (
        <p role="alert">{`Warning: ${add.data.warning}`}</p>
      )}
    </form>
  );
}

function readFields(element: HTMLFormElement | null) {
  const group = readText(element, 'group');
  const username = readText(element, 'username');
  const owned = element?.elements.namedItem('isAssistantOwned');

  return {
    kind: 'password' as const,
    label: readText(element, 'label'),
    origins: [new URL(readText(element, 'origin')).origin],
    username: username === '' ? null : username,
    secret: { password: readText(element, 'password') },
    ...(group === '' ? {} : { group }),
    isAssistantOwned: owned instanceof HTMLInputElement && owned.checked,
  };
}

function readText(element: HTMLFormElement | null, name: string): string {
  const control = element?.elements.namedItem(name);

  return control instanceof HTMLInputElement || control instanceof HTMLSelectElement
    ? control.value
    : '';
}
