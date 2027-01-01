import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { SlippedCard } from '../../system/design/slipped-card/slipped-card.tsx';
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
      <header className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Wallet</h1>
        <Link className={pageStyles.sectionLink} to={props.cardsPage}>
          Vault
        </Link>
      </header>
      <p className={pageStyles.muted}>
        nixie can use unlocked cards when your rules allow it. Add or lock cards in the Vault. Set
        spending limits with your bank.
      </p>
      <SlippedCard variant="panel">
        <section
          aria-labelledby="wallet-spending"
          className={css({
            display: 'grid',
            gridTemplateColumns: 'minmax(0,1fr)',
            gap: '3',
            padding: { base: '3', md: '5' },
          })}
        >
          <div className={pageStyles.rowHeader}>
            <h2 className={pageStyles.subheading} id="wallet-spending">
              Monthly spending
            </h2>
            <input
              className={css({ minHeight: '44px', width: { base: 'full', sm: 'auto' } })}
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
      </SlippedCard>
      <section aria-labelledby="wallet-purchases" className={pageStyles.stack}>
        <div
          className={css({
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            gap: '2',
            flexWrap: 'wrap',
            paddingTop: '3',
          })}
        >
          <h2 className={pageStyles.subheading} id="wallet-purchases">
            Purchases
          </h2>
          <p className={pageStyles.muted}>All months, newest first</p>
        </div>
        <WalletPurchases />
      </section>
    </main>
  );
}
