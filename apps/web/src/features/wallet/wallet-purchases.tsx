import { Empty, List, LoadMore, Loading } from '@heynixie/design-system';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildPurchasesQuery } from './build-purchases-query.ts';
import { PurchaseRow } from './purchase-row.tsx';

// The purchases, newest first.
export function WalletPurchases(): ReactNode {
  const nixie = useNixieClient();
  const [visitID] = useState(() => crypto.randomUUID());
  const read = useInfiniteQuery(buildPurchasesQuery(nixie, visitID));

  const problem = read.isFetchNextPageError ? null : (
    <ReadProblem read={read}>The purchases did not load.</ReadProblem>
  );

  if (read.data === undefined) {
    return read.isError ? problem : <Loading>Loading the purchases…</Loading>;
  }

  const purchases = read.data.pages.flatMap((page) => page.purchases);

  if (purchases.length === 0) {
    return read.isError ? problem : <Empty>nixie hasn’t made any purchases yet.</Empty>;
  }

  const details = new Map(
    read.data.pages
      .flatMap((page) => page.page?.details ?? [])
      .map((detail) => [detail.purchaseID, detail]),
  );

  return (
    <>
      {problem}
      <List aria-label="Purchases">
        {purchases.map((purchase) => (
          <PurchaseRow
            detail={details.get(purchase.purchaseID) ?? null}
            key={purchase.purchaseID}
            purchase={purchase}
          />
        ))}
      </List>
      {read.hasNextPage ? (
        <LoadMore
          failure={
            read.isFetchNextPageError
              ? `The older purchases did not load. ${describeRequestError(read.error)}`
              : undefined
          }
          isLoading={read.isFetching}
          label="Older purchases"
          onLoad={() => {
            void read.fetchNextPage();
          }}
        />
      ) : null}
    </>
  );
}
