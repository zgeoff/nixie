import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { useIsHydrated } from '../conversation/use-is-hydrated';
import { writeAfterPasskey } from '../place/write-after-passkey';
import { css } from '../styled-system/css';
import type { ModelKey } from '../types';
import { useNixieClient } from '../utils/use-nixie-client';
import { describeAdminError } from './describe-admin-error';

// The keys that model profiles name as `stored:<name>`: add one, or replace it. The key goes to the
// server and never comes back, so the page shows only its fingerprint.
export function ModelKeysSection(): ReactNode {
  const nixie = useNixieClient();
  const keys = useQuery(nixie.queryUtils.admin.readModelKeys.queryOptions());

  if (keys.isError) {
    return <p role="alert">The model keys did not load. Reload to try again.</p>;
  }

  if (!keys.isSuccess) {
    return <p>Reading the model keys…</p>;
  }

  if (keys.data.keys.length === 0) {
    return <p>No model profile names a stored key.</p>;
  }

  return (
    <ul aria-label="Model keys">
      {keys.data.keys.map((key) => (
        <ModelKeyRow key={key.name} modelKey={key} />
      ))}
    </ul>
  );
}

interface ModelKeyRowProps {
  readonly modelKey: ModelKey;
}

function ModelKeyRow(props: ModelKeyRowProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const isHydrated = useIsHydrated();
  const [hasKey, setHasKey] = useState(false);
  const keyInput = useRef<HTMLInputElement>(null);
  const name = props.modelKey.name;

  // The mutation takes no variables and reads the key from the field when it sends, because the
  // mutation cache keeps each mutation's variables for minutes after it ends.
  const save = useMutation({
    mutationFn: () =>
      writeAfterPasskey(
        nixie.client,
        { kind: 'admin', action: 'set_model_key', target: name },
        (passkey) =>
          nixie.client.admin.setModelKey({
            name,
            key: keyInput.current?.value ?? '',
            ...(passkey === undefined ? {} : { passkey }),
          }),
      ),
    onSuccess: () => {
      if (keyInput.current !== null) {
        keyInput.current.value = '';
      }

      setHasKey(false);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: nixie.queryUtils.admin.key() }),
  });

  const row = css({
    borderBottomWidth: '1px',
    display: 'flex',
    flexDirection: 'column',
    gap: '2',
    paddingBlock: '3',
  });

  const meta = css({ color: 'textMuted', fontSize: 'sm' });
  const form = css({ alignItems: 'center', display: 'flex', gap: '2' });

  return (
    <li aria-label={name} className={row}>
      <strong>{name}</strong>
      <span className={meta}>
        Used by {props.modelKey.profiles.join(', ')} ·{' '}
        {props.modelKey.fingerprint === null
          ? 'No key stored yet'
          : `Stored key ${props.modelKey.fingerprint}`}
      </span>
      <form
        aria-label={`Key for ${name}`}
        className={form}
        onSubmit={(event) => {
          event.preventDefault();

          if (hasKey) {
            save.mutate();
          }
        }}
      >
        <input
          aria-label={`New key for ${name}`}
          autoComplete="off"
          disabled={!isHydrated || save.isPending}
          onChange={(event) => {
            setHasKey(event.target.value !== '');
          }}
          ref={keyInput}
          type="password"
        />
        <button disabled={!isHydrated || save.isPending || !hasKey} type="submit">
          {props.modelKey.fingerprint === null ? 'Store key' : 'Replace key'}
        </button>
      </form>
      {save.isError ? <p role="alert">{describeAdminError(save.error)}</p> : null}
      {save.isSuccess ? <p role="status">The key is stored.</p> : null}
    </li>
  );
}
