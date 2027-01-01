import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useThreadOrigin } from '../../system/subjects/use-thread-origin.ts';
import { PurchaseAllowance } from './purchase-allowance.tsx';
import type { PurchaseDetail, ShownPurchase } from './types.ts';

export interface PurchaseRowProps {
  readonly purchase: ShownPurchase;
  readonly detail: PurchaseDetail | null;
}

// One purchase. An unconfirmed one says that the money may have left, with a button to mark it as
// never charged.
export function PurchaseRow(props: PurchaseRowProps): ReactNode {
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('wallet.read');
  const [forget, setForget] = useState<'closed' | 'asking' | 'forgotten'>('closed');
  const purchase = props.purchase;
  const item = forget === 'forgotten' ? null : purchase.item;
  const pageTotal = props.detail?.pageTotal ?? null;
  const threadID = props.detail?.threadID ?? null;
  const source = threadID === null ? null : { threadID, atMs: null };
  const payer = useThreadOrigin(source).origin;

  return (
    <li className={pageStyles.row}>
      <span
        className={css({
          textStyle: 'listWords',
          fontVariantNumeric: 'tabular-nums',
          '& strong': { textStyle: 'panelTitle' },
        })}
      >
        <strong>{item ?? 'Something you forgot'}</strong> at {purchase.shop},{' '}
        {purchase.charged ?? 'no figure in dollars'}, <ShownTime atMs={purchase.atMs} />
      </span>
      <span className={pageStyles.muted}>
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
      {item !== null && forget === 'asking' ? (
        <ForgetConfirmation
          label="Forget item"
          subject={{ type: 'wallet.purchase', id: purchase.purchaseID }}
          call={{ operation: 'wallet.forget', input: { purchaseID: purchase.purchaseID } }}
          question="Forget what you bought and its private checkout page? The shop, date and amounts stay."
          shownBy="wallet.read"
          onClosed={() => {
            setForget('closed');
          }}
          onForgotten={() => {
            setForget('forgotten');
            void queryClient.invalidateQueries({ queryKey: buildOperationKey('wallet.read') });
          }}
        />
      ) : null}
      {item !== null && forget === 'closed' ? (
        <button
          className={pageStyles.button}
          type="button"
          disabled={isCatchingUp}
          onClick={() => {
            setForget('asking');
          }}
        >
          Forget item
        </button>
      ) : null}
      {forget === 'forgotten' ? <AfterForgetLines /> : null}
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
      <p
        role="status"
        className={css({
          backgroundColor: 'bg.needsYou',
          borderRadius: 'panelField',
          padding: '14px',
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
        })}
      >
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
