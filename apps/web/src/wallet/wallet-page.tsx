import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client';
import { WalletPurchases } from './wallet-purchases';
import { WalletSpending } from './wallet-spending';

const layout = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '6',
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingBlock: '4',
  paddingInline: '4',
});

const heading = css({ fontSize: 'lg', fontWeight: 'semibold' });

// What nixie spent, where and why: this month's total for each card and each merchant, and the
// purchases, newest first. Your bank's limit on each card caps the spending.
export function WalletPage(): ReactNode {
  const nixie = useNixieClient();
  const [month, setMonth] = useState(() => new Date(nixie.clock.now()).toISOString().slice(0, 7));

  return (
    <main className={layout}>
      <h1 className={css({ fontSize: 'xl', fontWeight: 'bold' })}>Wallet</h1>
      <p>
        nixie pays with an unlocked card whenever your rules allow the purchase. Your bank’s limit
        on each card caps the spending, so set one there. The figures here are nixie’s estimates in
        US dollars.
      </p>
      <section aria-labelledby="wallet-spending-heading">
        <h2 id="wallet-spending-heading" className={heading}>
          Spent in{' '}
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
        </h2>
        <WalletSpending month={month} />
      </section>
      <section aria-labelledby="wallet-purchases-heading">
        <h2 id="wallet-purchases-heading" className={heading}>
          Purchases
        </h2>
        <WalletPurchases />
      </section>
    </main>
  );
}
