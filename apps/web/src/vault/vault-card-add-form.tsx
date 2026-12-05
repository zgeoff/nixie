import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useRef } from 'react';
import { useIsHydrated } from '../conversation/use-is-hydrated';
import { writeAfterPasskey } from '../place/write-after-passkey';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client';
import { describeVaultError } from './describe-vault-error';
import { readCardFields } from './read-card-fields';

const form = css({ display: 'flex', flexDirection: 'column', gap: '2', maxWidth: 'md' });

// Adds a payment card. The number, the expiry and the code go to the server once and never come
// back through a list: the page shows the card's label, currency and monthly budget.
export function VaultCardAddForm(): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const isHydrated = useIsHydrated();
  const groups = useQuery(nixie.queryUtils.vault.groups.list.queryOptions());
  const formElement = useRef<HTMLFormElement>(null);

  // The mutation reads the fields when it sends, because the mutation cache keeps each mutation's
  // variables for minutes after it ends.
  const add = useMutation({
    mutationFn: () => {
      const fields = readCardFields(formElement.current);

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
      aria-label="Add a card"
      className={form}
      onSubmit={(event) => {
        event.preventDefault();
        add.mutate();
      }}
      ref={formElement}
    >
      <label>
        Card label
        <input autoComplete="off" name="label" required />
      </label>
      <label>
        Billing currency, such as AUD
        <input autoComplete="off" name="currency" />
      </label>
      <label>
        Card number
        <input autoComplete="off" inputMode="numeric" name="number" required type="password" />
      </label>
      <label>
        Expiry, such as 12/30
        <input autoComplete="off" name="expiry" required />
      </label>
      <label>
        Security code
        <input autoComplete="off" name="code" required type="password" />
      </label>
      <label>
        Payment frames the card may fill, one https origin on each line
        <textarea name="frameOrigins" />
      </label>
      <label>
        Card group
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
        Monthly budget in US dollars, 65.00 when left empty
        <input autoComplete="off" inputMode="decimal" name="monthlyBudget" />
      </label>
      <button disabled={!isHydrated || add.isPending} type="submit">
        Add card
      </button>
      {add.isError ? <p role="alert">{describeVaultError(add.error)}</p> : null}
      {add.isSuccess ? <p role="status">The card is added.</p> : null}
    </form>
  );
}
