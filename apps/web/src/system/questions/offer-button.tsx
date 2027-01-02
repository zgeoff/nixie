import { Pressable } from '@heynixie/design-system';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { PressError } from '../act/press-error.tsx';
import { PressWait } from '../act/press-wait.tsx';
import { runOperation } from '../act/run-operation.ts';
import { usePress } from '../act/use-press.ts';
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
      <div>
        <Pressable
          disabled={props.isDisabled || run.isPending}
          kind="plain"
          label={props.offer.label}
          onClick={() => {
            run.mutate();
          }}
          size="small"
        />
      </div>
      <PressWait press={press} />
      <PressError error={run.error}>That did not happen, so this still waits.</PressError>
    </>
  );
}
