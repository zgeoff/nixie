import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client';

interface WalletSpendingProps {
  readonly month: string;
}

const row = css({ borderBottomWidth: '1px', display: 'flex', gap: '3', paddingBlock: '2' });

// The month's total for each card, and for each merchant, highest first
export function WalletSpending(props: WalletSpendingProps): ReactNode {
  const nixie = useNixieClient();

  const spending = useQuery(
    nixie.queryUtils.wallet.spending.queryOptions({ input: { month: props.month } }),
  );

  if (spending.isError) {
    return <p role="alert">The spending did not load. Reload to try again.</p>;
  }

  if (!spending.isSuccess) {
    return <p>Reading the spending…</p>;
  }

  const data = spending.data;

  return (
    <div>
      <h3>Cards</h3>
      <ul aria-label="Spent per card">
        {data.cards.map((card) => (
          <li className={row} key={card.shortID ?? 'forgotten'}>
            <span>{card.label}</span>
            <span>{card.spent} USD</span>
          </li>
        ))}
      </ul>
      <h3>Merchants</h3>
      {data.merchants.length === 0 ? (
        <p>nixie spent nothing this month.</p>
      ) : (
        <ul aria-label="Spent per merchant">
          {data.merchants.map((merchant) => (
            <li className={row} key={merchant.merchant}>
              <span>{merchant.merchant}</span>
              <span>
                {merchant.spent} USD in {merchant.purchases}{' '}
                {merchant.purchases === 1 ? 'purchase' : 'purchases'}
              </span>
            </li>
          ))}
        </ul>
      )}
      {data.unpriced === 0 ? null : (
        <p>
          {data.unpriced} {data.unpriced === 1 ? 'purchase has' : 'purchases have'} no figure in
          dollars, because nixie had no exchange rate for the day.
        </p>
      )}
    </div>
  );
}
