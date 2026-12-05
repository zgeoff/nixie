import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useRef } from 'react';
import { useIsHydrated } from '../conversation/use-is-hydrated';
import { writeAfterPasskey } from '../place/write-after-passkey';
import { css } from '../styled-system/css';
import type { VaultEntry } from '../types';
import { useNixieClient } from '../utils/use-nixie-client';
import { describeVaultError } from './describe-vault-error';

interface VaultCardBudgetFormProps {
  readonly entry: VaultEntry;
}

const form = css({ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '2' });

// Changes how much a card may spend in a month, in US dollars. The change asks for your passkey.
export function VaultCardBudgetForm(props: VaultCardBudgetFormProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const isHydrated = useIsHydrated();
  const entry = props.entry;
  const input = useRef<HTMLInputElement>(null);

  const save = useMutation({
    mutationFn: () => {
      const fields = { account: entry.account, monthlyBudget: input.current?.value ?? '' };

      return writeAfterPasskey(
        nixie.client,
        { kind: 'vault_write', request: { op: 'update', fields } },
        (passkey) =>
          nixie.client.vault.update({ ...fields, ...(passkey === undefined ? {} : { passkey }) }),
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: nixie.queryUtils.vault.key() }),
  });

  return (
    <form
      aria-label={`Change the monthly budget of ${entry.label ?? entry.account}`}
      className={form}
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <label>
        Monthly budget in US dollars
        <input
          autoComplete="off"
          defaultValue={entry.monthlyBudget ?? ''}
          inputMode="decimal"
          name="monthlyBudget"
          ref={input}
          required
        />
      </label>
      <button disabled={!isHydrated || save.isPending} type="submit">
        Save budget
      </button>
      {save.isError ? <p role="alert">{describeVaultError(save.error)}</p> : null}
    </form>
  );
}
