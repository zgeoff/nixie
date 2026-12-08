import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useIsHydrated } from '../conversation/use-is-hydrated';
import { css } from '../styled-system/css';
import type { WalletPurchase } from '../types';
import { useNixieClient } from '../utils/use-nixie-client';
import { describeAllowedBy } from './describe-allowed-by';

const item = css({ borderBottomWidth: '1px', paddingBlock: '2' });

// The purchases, newest first. A purchase from a task links to the task, and one from the
// conversation links to the conversation. An unconfirmed purchase says the money may have left, with
// a button to mark it as never charged.
export function WalletPurchases(): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const isHydrated = useIsHydrated();

  const purchases = useQuery(
    nixie.queryUtils.wallet.purchases.queryOptions({ input: { before: null } }),
  );

  const markNotCharged = useMutation({
    mutationFn: (purchase: string) => nixie.client.wallet.markNotCharged({ purchase }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: nixie.queryUtils.wallet.key() }),
  });

  if (purchases.isError) {
    return <p role="alert">The purchases did not load. Reload to try again.</p>;
  }

  if (!purchases.isSuccess) {
    return <p>Reading the purchases…</p>;
  }

  if (purchases.data.purchases.length === 0) {
    return <p>nixie has made no purchase yet.</p>;
  }

  return (
    <ul aria-label="Purchases">
      {purchases.data.purchases.map((purchase) => (
        <li className={item} key={purchase.shortID}>
          <strong>{purchase.item}</strong> at {purchase.merchant}, {purchase.charged ?? 'no figure'}{' '}
          USD, {new Date(purchase.at).toLocaleString()}
          <div>
            {describePageTotal(purchase)} · {describeAllowedBy(purchase.allowedBy)}
            {purchase.repeats === null ? '' : ` · repeats ${purchase.repeats}`}
          </div>
          <PurchaseOrigin purchase={purchase} />
          {purchase.status === 'unconfirmed' ? (
            <p role="status">
              nixie could not tell whether the money left. Check your bank’s app.{' '}
              <button
                disabled={!isHydrated || markNotCharged.isPending}
                onClick={() => {
                  markNotCharged.mutate(purchase.shortID);
                }}
                type="button"
              >
                Never charged
              </button>
            </p>
          ) : null}
          {purchase.status === 'not_charged' ? <p>You marked it as never charged.</p> : null}
        </li>
      ))}
    </ul>
  );
}

function describePageTotal(purchase: WalletPurchase): string {
  return purchase.pageTotal === null ? 'no total found' : `page total ${purchase.pageTotal}`;
}

interface PurchaseOriginProps {
  readonly purchase: WalletPurchase;
}

function PurchaseOrigin(props: PurchaseOriginProps): ReactNode {
  const origin = props.purchase.origin;

  if (origin === null) {
    return null;
  }

  return origin.kind === 'task' ? (
    <Link params={{ taskID: origin.task }} to="/tasks/$taskID">
      The task that made it
    </Link>
  ) : (
    <Link to="/">The conversation that made it</Link>
  );
}
