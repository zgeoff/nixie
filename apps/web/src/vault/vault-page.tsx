import type { ReactNode } from 'react';
import { css } from '../styled-system/css';
import { VaultAddForm } from './vault-add-form';
import { VaultCardAddForm } from './vault-card-add-form';
import { VaultEntries } from './vault-entries';
import { VaultGroups } from './vault-groups';

const layout = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '6',
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingBlock: '4',
  paddingInline: '4',
});

// The vault of the assistant's account secrets. A change asks for your passkey, and a reveal asks for
// a fresh tap each time.
export function VaultPage(): ReactNode {
  return (
    <main className={layout}>
      <h1 className={css({ fontSize: 'xl', fontWeight: 'bold' })}>Vault</h1>
      <p>
        The passwords of the accounts nixie signs in to, and the payment cards it may use. nixie
        holds each one sealed, and only a fresh tap of your passkey shows it to you.
      </p>
      <section aria-labelledby="vault-entries-heading">
        <h2 id="vault-entries-heading" className={css({ fontSize: 'lg', fontWeight: 'semibold' })}>
          Entries
        </h2>
        <VaultEntries />
      </section>
      <section aria-labelledby="vault-add-heading">
        <h2 id="vault-add-heading" className={css({ fontSize: 'lg', fontWeight: 'semibold' })}>
          Add an entry
        </h2>
        <VaultAddForm />
      </section>
      <section aria-labelledby="vault-add-card-heading">
        <h2 id="vault-add-card-heading" className={css({ fontSize: 'lg', fontWeight: 'semibold' })}>
          Add a card
        </h2>
        <VaultCardAddForm />
      </section>
      <VaultGroups />
    </main>
  );
}
