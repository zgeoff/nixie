import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ReadProblem } from './read-problem.tsx';

export interface WalletSpendingProps {
  // such as 2026-11
  readonly month: string;
}

const row = css({
  borderBottomWidth: '1px',
  borderColor: 'border.hairline',
  display: 'flex',
  gap: '10px',
  justifyContent: 'space-between',
  paddingBlock: '12px',
  alignItems: 'baseline',
  '& span:first-child': { textStyle: 'menuItem', minWidth: '0' },
  '& span:last-child': { textAlign: 'end', fontVariantNumeric: 'tabular-nums', maxWidth: '56%' },
});

const heading = css({ textStyle: 'panelTitle', paddingBottom: '8px' });

const totals = css({
  display: 'grid',
  gridTemplateColumns: { base: 'minmax(0,1fr)', lg: 'repeat(2,minmax(0,1fr))' },
  gap: '24px',
  paddingBlock: '8px',
});

// The month's total for each card, and for each shop, highest first.
export function WalletSpending(props: WalletSpendingProps): ReactNode {
  const nixie = useNixieClient();
  const isCatchingUp = useCatchingUp('wallet.read');

  const read = useQuery(
    buildOperationQuery(nixie, 'wallet.read', { month: props.month, limit: 1 }),
  );

  if (read.isError) {
    return (
      <ReadProblem
        error={read.error}
        onRetry={() => {
          void read.refetch();
        }}
        sentence="The spending did not load."
      />
    );
  }

  if (read.data === undefined || isCatchingUp) {
    return <p className={pageStyles.muted}>Loading the spending…</p>;
  }

  const page = read.data.page;
  const shops = page?.shops ?? [];
  const unpriced = page?.unpriced ?? 0;

  return (
    <>
      <div className={totals}>
        <div>
          <h3 className={heading}>Cards</h3>
          <ul aria-label="Spent per card" className={pageStyles.list}>
            {read.data.cards.map((card) => (
              <li className={row} key={card.entryID}>
                <span>{card.label}</span>
                <span>{card.spent}</span>
              </li>
            ))}
            {page === undefined ? null : (
              <li className={row}>
                <span>Forgotten cards</span>
                <span>{page.forgottenCards}</span>
              </li>
            )}
          </ul>
        </div>
        <div>
          <h3 className={heading}>Shops</h3>
          {shops.length === 0 ? (
            <p>nixie spent nothing this month.</p>
          ) : (
            <ul aria-label="Spent per shop" className={pageStyles.list}>
              {shops.map((shop) => (
                <li className={row} key={shop.shop}>
                  <span>{shop.shop}</span>
                  <span>
                    {shop.spent} in {shop.purchases}{' '}
                    {shop.purchases === 1 ? 'purchase' : 'purchases'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {unpriced === 0 ? null : (
        <p>
          {unpriced} {unpriced === 1 ? 'purchase has' : 'purchases have'} no figure in dollars,
          because nixie had no exchange rate for the day.
        </p>
      )}
    </>
  );
}
