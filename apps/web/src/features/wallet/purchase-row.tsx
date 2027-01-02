import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ActionMenu } from '../../system/design/action-menu/action-menu.tsx';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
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
  const source = item === null || threadID === null ? null : { threadID, atMs: null };
  const payer = useThreadOrigin(source).origin;

  return (
    <li className={pageStyles.row}>
      <div className={pageStyles.rowHeader}>
        <div className={css({ flex: '1 1 50%' })}>
          <strong className={css({ textStyle: 'panelTitle' })}>
            {item ?? 'Something you forgot'}
          </strong>
          <p className={css({ textStyle: 'listDetail' })}>{purchase.shop}</p>
        </div>
        <div
          className={css({
            marginInlineStart: 'auto',
            textAlign: 'end',
            fontVariantNumeric: 'tabular-nums',
          })}
        >
          <p className={css({ textStyle: 'panelTitle' })}>{purchase.amount}</p>
          {purchase.charged === purchase.amount ? null : (
            <p className={pageStyles.muted}>
              {purchase.charged === null ? 'No USD estimate' : `About ${purchase.charged}`}
            </p>
          )}
        </div>
      </div>
      <p className={pageStyles.muted}>
        <ShownTime atMs={purchase.atMs} />
      </p>
      {pageTotal === purchase.amount && purchase.repeats === null ? null : (
        <div className={pageStyles.actions}>
          {pageTotal === purchase.amount ? null : (
            <span className={pageStyles.muted}>
              {pageTotal === null ? 'No checkout total' : `Checkout total ${pageTotal}`}
            </span>
          )}
          {purchase.repeats === null ? null : (
            <span className={pageStyles.muted}>Repeats {purchase.repeats}</span>
          )}
        </div>
      )}
      <div className={pageStyles.rowHeader}>
        <span className={pageStyles.muted}>
          <PurchaseAllowance
            actionID={props.detail?.actionID ?? null}
            allowedBy={purchase.allowedBy}
          />
        </span>
        {item === null ? null : (
          <ActionMenu
            label={`Actions for ${item}`}
            items={[
              {
                label: 'Forget item',
                disabled: isCatchingUp,
                onSelect: () => {
                  setForget('asking');
                },
              },
            ]}
          />
        )}
      </div>
      {payer === null ? null : (
        <div>
          <Link className={pageStyles.sectionLink} to={payer.to}>
            {payer.to === '/' ? 'View in Yap' : `View in Yap · ${payer.label}`}
          </Link>
        </div>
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
      {forget === 'forgotten' ? <AfterForgetLines /> : null}
      {purchase.status === 'unconfirmed' ? (
        <NeverCharged
          purchaseID={purchase.purchaseID}
          shop={purchase.shop}
          amount={purchase.amount}
        />
      ) : null}
      {purchase.status === 'not-charged' ? <p>You marked it as never charged.</p> : null}
    </li>
  );
}

function NeverCharged(props: Pick<ShownPurchase, 'purchaseID' | 'shop' | 'amount'>): ReactNode {
  const purchaseID = props.purchaseID;
  const [confirmation, setConfirmation] = useState<'closed' | 'asking'>('closed');
  const isCatchingUp = useCatchingUp('wallet.read');
  const press = usePress('wallet.mark-not-charged', purchaseID);
  const queryClient = useQueryClient();

  const close = () => {
    mark.reset();

    setConfirmation('closed');
  };

  const mark = useMutation({
    mutationFn: () => runOperation(press, { purchaseID }),
    onSuccess: () => {
      setConfirmation('closed');
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: buildOperationKey('wallet.read') }),
  });

  return (
    <>
      <div
        role="group"
        aria-label="Unconfirmed purchase"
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
        <p className={css({ textStyle: 'reason', flex: '1 1 18rem' })}>
          <strong>Unconfirmed. </strong>
          Check your bank’s app to see if the charge went through.
        </p>
        <Pressable
          kind="plain"
          size="small"
          label="Never charged"
          aria-haspopup="dialog"
          disabled={isCatchingUp || mark.isPending}
          onClick={() => {
            setConfirmation('asking');
          }}
        />
      </div>
      {confirmation === 'asking' ? (
        <ConfirmationDialog
          heading="Mark as never charged?"
          onDismiss={mark.isPending ? null : close}
        >
          <strong>
            {props.shop} · {props.amount}
          </strong>
          <p>
            Only confirm if your bank shows no charge. This removes the purchase from totals and
            stops duplicate payment warnings. You can’t undo this or cancel a payment here.
          </p>
          <ConfirmButtons
            cancelLabel="Cancel"
            confirmLabel="Mark as never charged"
            disabled={isCatchingUp || mark.isPending}
            pending={mark.isPending}
            onCancel={close}
            onConfirm={() => {
              mark.mutate();
            }}
          />
          <PressWait press={press} />
          {mark.isError ? (
            <p role="alert">{describePressError('The purchase was not marked.', mark.error)}</p>
          ) : null}
        </ConfirmationDialog>
      ) : null}
    </>
  );
}
