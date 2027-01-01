import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { WalletModuleOptions } from './types.ts';
import { WalletPurchases } from './wallet-purchases.tsx';
import { WalletSpending } from './wallet-spending.tsx';

// What nixie spent, where and why: a month's total for each card and each shop, then the purchases.
export function WalletPage(props: WalletModuleOptions): ReactNode {
  const nixie = useNixieClient();
  const [month, setMonth] = useState(() => new Date(nixie.now()).toISOString().slice(0, 7));

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Wallet</h1>
      <p className={pageStyles.muted}>
        nixie pays with an unlocked card whenever your rules allow the purchase. Your bank’s limit
        on each card caps the spending, so set one there. The figures here are nixie’s estimates in
        US dollars. Add and lock your cards in the{' '}
        <Link className={pageStyles.link} to={props.cardsPage}>
          Vault
        </Link>
        .
      </p>
      <section aria-labelledby="wallet-spending" className={pageStyles.stack}>
        <div className={pageStyles.rowHeader}>
          <h2 className={pageStyles.subheading} id="wallet-spending">
            Monthly spending
          </h2>
          <input
            aria-label="Month"
            onChange={(event) => {
              if (/^\d{4}-(?:0[1-9]|1[0-2])$/u.test(event.target.value)) {
                setMonth(event.target.value);
              }
            }}
            type="month"
            value={month}
          />
        </div>
        <WalletSpending month={month} />
      </section>
      <section aria-labelledby="wallet-purchases" className={pageStyles.stack}>
        <h2 className={pageStyles.subheading} id="wallet-purchases">
          Purchases
        </h2>
        <WalletPurchases />
      </section>
    </main>
  );
}
