import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildPurchasesQuery } from './build-purchases-query.ts';
import { PurchaseRow } from './purchase-row.tsx';
import { ReadProblem } from './read-problem.tsx';

// The purchases, newest first.
export function WalletPurchases(): ReactNode {
  const nixie = useNixieClient();
  const [visitID] = useState(() => crypto.randomUUID());
  const read = useInfiniteQuery(buildPurchasesQuery(nixie, visitID));

  if (read.isError) {
    return (
      <ReadProblem
        error={read.error}
        onRetry={() => {
          void read.refetch();
        }}
        sentence="The purchases did not load."
      />
    );
  }

  if (read.data === undefined) {
    return <p className={pageStyles.muted}>Loading the purchases…</p>;
  }

  const purchases = read.data.pages.flatMap((page) => page.purchases);

  if (purchases.length === 0) {
    return <p>nixie has made no purchase yet.</p>;
  }

  const details = new Map(
    read.data.pages
      .flatMap((page) => page.page?.details ?? [])
      .map((detail) => [detail.purchaseID, detail]),
  );

  return (
    <>
      <ul aria-label="Purchases" className={pageStyles.list}>
        {purchases.map((purchase) => (
          <PurchaseRow
            detail={details.get(purchase.purchaseID) ?? null}
            key={purchase.purchaseID}
            purchase={purchase}
          />
        ))}
      </ul>
      {read.hasNextPage ? (
        <button
          className={pageStyles.button}
          type="button"
          disabled={read.isFetching}
          onClick={() => {
            void read.fetchNextPage();
          }}
        >
          Older purchases
        </button>
      ) : null}
    </>
  );
}
