import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { PressWait } from '../act/press-wait.tsx';
import { runOperation } from '../act/run-operation.ts';
import { usePress } from '../act/use-press.ts';
import { describePressError } from '../errors/describe-press-error.ts';
import { pageStyles } from '../shell/page-styles.ts';
import type { CardOffer } from './collect-card-offers.ts';
import type { Question } from './types.ts';

export interface OfferButtonProps {
  readonly offer: CardOffer;
  readonly question: Question;
  readonly isDisabled: boolean;

  // told as the offer's own operation starts and ends, so the page keeps the card out of other answers
  readonly onBusy: (isBusy: boolean) => void;

  // approves the card, once the offered operation is done
  readonly onDone: () => void;
}

// Something else to do about the action, which then approves it. When nixie refuses the first part, the
// card still waits and says why.
export function OfferButton(props: OfferButtonProps): ReactNode {
  const press = usePress(props.offer.operation, props.question);

  const run = useMutation({
    onMutate: () => {
      props.onBusy(true);
    },
    mutationFn: () => runOperation(press, props.offer.input),
    onSuccess: props.onDone,
    onError: () => {
      props.onBusy(false);
    },
  });

  return (
    <>
      <button
        className={pageStyles.button}
        disabled={props.isDisabled || run.isPending}
        onClick={() => {
          run.mutate();
        }}
        type="button"
      >
        {props.offer.label}
      </button>
      <PressWait press={press} />
      {run.isError ? (
        <p role="alert">
          {describePressError('That did not happen, so this still waits.', run.error)}
        </p>
      ) : null}
    </>
  );
}
