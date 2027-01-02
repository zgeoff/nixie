import { ActionMenu, ConfirmDialog, Notice, Pressable, Row, Stack } from '@heynixie/design-system';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Fragment, useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { InlineLink } from '../../system/links/inline-link.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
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
  const notes = collectAmountNotes(purchase, props.detail?.pageTotal ?? null);
  const threadID = props.detail?.threadID ?? null;
  const source = item === null || threadID === null ? null : { threadID, atMs: null };
  const payer = useThreadOrigin(source).origin;
  const isNoted = forget === 'forgotten' || purchase.status !== 'paid';

  return (
    <Row
      end={
        <>
          <strong>{purchase.amount}</strong>
          {item === null ? null : (
            <ActionMenu
              items={[
                {
                  label: 'Forget item',
                  disabled: isCatchingUp,
                  onSelect: () => {
                    setForget('asking');
                  },
                },
              ]}
              label={`Actions for ${item}`}
            />
          )}
          {item !== null && forget === 'asking' ? (
            <ForgetConfirmation
              call={{ operation: 'wallet.forget', input: { purchaseID: purchase.purchaseID } }}
              label="Forget item"
              onClosed={() => {
                setForget('closed');
              }}
              onForgotten={() => {
                setForget('forgotten');
                void queryClient.invalidateQueries({ queryKey: buildOperationKey('wallet.read') });
              }}
              question="Forget what you bought and its private checkout page? The shop, date and amounts stay."
              shownBy="wallet.read"
              subject={{ type: 'wallet.purchase', id: purchase.purchaseID }}
            />
          ) : null}
        </>
      }
      facts={
        <>
          <p>
            <span>{purchase.shop}</span> · <ShownTime atMs={purchase.atMs} />
            {payer === null ? null : (
              <>
                {' '}
                ·{' '}
                <InlineLink to={payer.to}>
                  {payer.to === '/' ? 'View in Yap' : `View in Yap · ${payer.label}`}
                </InlineLink>
              </>
            )}
          </p>
          <p>
            <span>
              <PurchaseAllowance
                actionID={props.detail?.actionID ?? null}
                allowedBy={purchase.allowedBy}
              />
            </span>
            {notes.map((note) => (
              <Fragment key={note}>
                {' '}
                · <span>{note}</span>
              </Fragment>
            ))}
          </p>
        </>
      }
      title={item ?? 'Something you forgot'}
    >
      {isNoted ? (
        <Stack gap="tight">
          {forget === 'forgotten' ? <AfterForgetLines /> : null}
          {purchase.status === 'unconfirmed' ? (
            <NeverCharged
              amount={purchase.amount}
              purchaseID={purchase.purchaseID}
              shop={purchase.shop}
            />
          ) : null}
          {purchase.status === 'not-charged' ? <p>You marked it as never charged.</p> : null}
        </Stack>
      ) : null}
    </Row>
  );
}

// What the amount leaves out: the estimate, a checkout total that differs, and how often it repeats.
function collectAmountNotes(purchase: ShownPurchase, pageTotal: string | null): readonly string[] {
  const estimate = purchase.charged === null ? 'No USD estimate' : `About ${purchase.charged}`;
  const checkout = pageTotal === null ? 'No checkout total' : `Checkout total ${pageTotal}`;

  return [
    ...(purchase.charged === purchase.amount ? [] : [estimate]),
    ...(pageTotal === purchase.amount ? [] : [checkout]),
    ...(purchase.repeats === null ? [] : [`Repeats ${purchase.repeats}`]),
  ];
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
      <div aria-label="Unconfirmed purchase" role="group">
        <Notice
          action={
            <Pressable
              aria-haspopup="dialog"
              disabled={isCatchingUp || mark.isPending}
              kind="plain"
              label="Never charged"
              onClick={() => {
                setConfirmation('asking');
              }}
              size="small"
            />
          }
          tone="pink"
        >
          <strong>Unconfirmed. </strong>
          Check your bank’s app to see if the charge went through.
        </Notice>
      </div>
      {confirmation === 'asking' ? (
        <ConfirmDialog
          cancelLabel="Cancel"
          confirmLabel="Mark as never charged"
          heading="Mark as never charged?"
          isDisabled={isCatchingUp || mark.isPending}
          isPending={mark.isPending && press.openSheet === null}
          onCancel={close}
          onConfirm={() => {
            mark.mutate();
          }}
          status={
            <>
              <PressWait press={press} />
              <PressError error={mark.error}>The purchase was not marked.</PressError>
            </>
          }
        >
          <strong>
            {props.shop} · {props.amount}
          </strong>
          <p>
            Only confirm if your bank shows no charge. This removes the purchase from totals and
            stops duplicate payment warnings. You can’t undo this or cancel a payment here.
          </p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}
