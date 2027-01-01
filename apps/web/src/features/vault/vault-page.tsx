import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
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

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Vault</h1>
      <p className={pageStyles.muted}>
        The passwords of the accounts nixie signs in to, and the payment cards it may use. nixie
        holds each one sealed, and only a fresh tap of your passkey shows it to you.
      </p>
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
      {vault.data === undefined ? null : (
        <>
          <nav
            aria-label="Vault sections"
            className={css({
              display: 'flex',
              flexWrap: 'wrap',
              gap: '8px',
              '& a': {
                display: 'inline-flex',
                alignItems: 'center',
                minHeight: '44px',
                backgroundColor: 'bg.slip',
                color: 'text',
                borderRadius: 'round',
                textStyle: 'menuItem',
                paddingInline: '14px',
                _hover: { color: 'link' },
              },
            })}
          >
            <a href="#vault-add-heading">Add an entry</a>
            {vault.data.takesCards ? <a href="#vault-add-card-heading">Add a card</a> : null}
            <a href="#vault-groups-heading">Groups</a>
            <a href="#locked-secrets-heading">Locked secrets</a>
          </nav>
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
                    takesCards={vault.data.takesCards}
                  />
                ))}
              </ul>
            )}
          </section>
          <section aria-labelledby="vault-add-heading" className={pageStyles.stack}>
            <h2 tabIndex={-1} className={pageStyles.subheading} id="vault-add-heading">
              Add an entry
            </h2>
            <AddEntryForm groups={vault.data.groups} />
          </section>
          {vault.data.takesCards ? (
            <section aria-labelledby="vault-add-card-heading" className={pageStyles.stack}>
              <h2 tabIndex={-1} className={pageStyles.subheading} id="vault-add-card-heading">
                Add a card
              </h2>
              <AddCardForm groups={vault.data.groups} />
            </section>
          ) : null}
          <VaultGroups entries={vault.data.entries} groups={vault.data.groups} />
        </>
      )}
      {vault.isPending ? null : <LockedSecrets />}
    </main>
  );
}
