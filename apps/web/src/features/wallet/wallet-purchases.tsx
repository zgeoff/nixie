import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { PURCHASE_PAGE } from './constants.ts';
import { PurchaseRow } from './purchase-row.tsx';
import { ReadProblem } from './read-problem.tsx';
import type { WalletModuleOptions } from './types.ts';

export type WalletPurchasesProps = Pick<WalletModuleOptions, 'linkPayer'>;

// The purchases, newest first.
export function WalletPurchases(props: WalletPurchasesProps): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'wallet.read', { limit: PURCHASE_PAGE }));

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

  if (read.data.purchases.length === 0) {
    return <p>nixie has made no purchase yet.</p>;
  }

  const details = new Map(read.data.page?.details.map((detail) => [detail.purchaseID, detail]));

  return (
    <ul aria-label="Purchases" className={pageStyles.list}>
      {read.data.purchases.map((purchase) => (
        <PurchaseRow
          detail={details.get(purchase.purchaseID) ?? null}
          key={purchase.purchaseID}
          linkPayer={props.linkPayer}
          purchase={purchase}
        />
      ))}
    </ul>
  );
}
