import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { PurchaseAllowance } from './purchase-allowance.tsx';
import type { PurchaseDetail, ShownPurchase, WalletModuleOptions } from './types.ts';

export interface PurchaseRowProps extends Pick<WalletModuleOptions, 'linkPayer'> {
  readonly purchase: ShownPurchase;
  readonly detail: PurchaseDetail | null;
}

// One purchase. An unconfirmed one says that the money may have left, with a button to mark it as
// never charged.
export function PurchaseRow(props: PurchaseRowProps): ReactNode {
  const purchase = props.purchase;
  const pageTotal = props.detail?.pageTotal ?? null;
  const threadID = props.detail?.threadID ?? null;
  const payer = threadID === null ? null : props.linkPayer(threadID);

  return (
    <li className={pageStyles.row}>
      <span>
        <strong>{purchase.item ?? 'Something you forgot'}</strong> at {purchase.shop},{' '}
        {purchase.charged ?? 'no figure in dollars'}, <ShownTime atMs={purchase.atMs} />
      </span>
      <span>
        {pageTotal === null ? 'no total found' : `page total ${pageTotal}`}
        {' · '}
        <PurchaseAllowance
          actionID={props.detail?.actionID ?? null}
          allowedBy={purchase.allowedBy}
        />
        {purchase.repeats === null ? '' : ` · repeats ${purchase.repeats}`}
      </span>
      {payer === null ? null : (
        <Link className={pageStyles.link} to={payer.to}>
          {payer.label}
        </Link>
      )}
      {purchase.status === 'unconfirmed' ? <NeverCharged purchaseID={purchase.purchaseID} /> : null}
      {purchase.status === 'not-charged' ? <p>You marked it as never charged.</p> : null}
    </li>
  );
}

function NeverCharged(props: Pick<ShownPurchase, 'purchaseID'>): ReactNode {
  const purchaseID = props.purchaseID;
  const press = usePress('wallet.mark-not-charged', purchaseID);
  const queryClient = useQueryClient();

  const mark = useMutation({
    mutationFn: () => runOperation(press, { purchaseID }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: buildOperationKey('wallet.read') }),
  });

  return (
    <>
      <p role="status">
        nixie could not tell whether the money left. Check your bank’s app.{' '}
        <button
          className={pageStyles.button}
          disabled={mark.isPending}
          onClick={() => {
            mark.mutate();
          }}
          type="button"
        >
          Never charged
        </button>
      </p>
      <PressWait press={press} />
      {mark.isError ? (
        <p role="alert">{describePressError('The purchase was not marked.', mark.error)}</p>
      ) : null}
    </>
  );
}
