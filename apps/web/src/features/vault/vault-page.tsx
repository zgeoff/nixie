import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { DAMAGED_MAY_LEAVE_QUOTES_TEXT } from '../../system/forget/constants.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { AddCardForm } from './add-card-form.tsx';
import { AddEntryForm } from './add-entry-form.tsx';
import { EntryRow } from './entry-row.tsx';
import { LockedSecrets } from './locked-secrets.tsx';
import { VaultGroups } from './vault-groups.tsx';

// The accounts and cards that nixie types for you, the groups they sit in, and your locks.
export function VaultPage(): ReactNode {
  const nixie = useNixieClient();
  const vault = useQuery(buildOperationQuery(nixie, 'vault.read-entries', {}));
  const [mayLeaveQuotes, setMayLeaveQuotes] = useState(false);

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Vault</h1>
      <p>
        The passwords of the accounts nixie signs in to, and the payment cards it may use. nixie
        holds each one sealed, and only a fresh tap of your passkey shows it to you.
      </p>
      {mayLeaveQuotes ? <p role="status">{DAMAGED_MAY_LEAVE_QUOTES_TEXT}</p> : null}
      {vault.isPending ? <p className={pageStyles.muted}>Loading the vault…</p> : null}
      {vault.isError ? (
        <p role="alert">
          The vault did not load. {describeRequestError(vault.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void vault.refetch();
            }}
            type="button"
          >
            Load it again
          </button>
        </p>
      ) : null}
      {vault.isSuccess ? (
        <>
          <section aria-labelledby="vault-entries-heading" className={pageStyles.stack}>
            <h2 className={pageStyles.subheading} id="vault-entries-heading">
              Entries
            </h2>
            {vault.data.entries.length === 0 ? (
              <p className={pageStyles.muted}>The vault holds no entry yet.</p>
            ) : (
              <ul aria-label="Entries" className={pageStyles.list}>
                {vault.data.entries.map((entry) => (
                  <EntryRow
                    entry={entry}
                    groups={vault.data.groups}
                    key={entry.entryID}
                    onForgotten={setMayLeaveQuotes}
                    takesCards={vault.data.takesCards}
                  />
                ))}
              </ul>
            )}
          </section>
          <section aria-labelledby="vault-add-heading" className={pageStyles.stack}>
            <h2 className={pageStyles.subheading} id="vault-add-heading">
              Add an entry
            </h2>
            <AddEntryForm groups={vault.data.groups} />
          </section>
          {vault.data.takesCards ? (
            <section aria-labelledby="vault-add-card-heading" className={pageStyles.stack}>
              <h2 className={pageStyles.subheading} id="vault-add-card-heading">
                Add a card
              </h2>
              <AddCardForm groups={vault.data.groups} />
            </section>
          ) : null}
          <VaultGroups entries={vault.data.entries} groups={vault.data.groups} />
        </>
      ) : null}
      {vault.isPending ? null : <LockedSecrets />}
    </main>
  );
}
