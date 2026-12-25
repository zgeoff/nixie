import type { ReactNode } from 'react';
import { useState } from 'react';
import type { CardOffer } from './collect-card-offers.ts';
import { OfferButton } from './offer-button.tsx';
import type { Question } from './types.ts';

export interface OfferButtonsProps {
  // what the card still offers
  readonly offers: readonly CardOffer[];
  readonly question: Question;
  readonly isDisabled: boolean;

  // told as an offer's own operation starts and ends
  readonly onBusy: (isBusy: boolean) => void;

  // approves the card, once an offered operation is done
  readonly onDone: () => void;
}

// What the card offers beside the approval. The last one that you pressed stays, off, when the card stops
// offering it, so the card can still say what became of the press.
export function OfferButtons(props: OfferButtonsProps): ReactNode {
  const [pressed, setPressed] = useState<CardOffer | null>(null);
  const isGone = pressed !== null && !props.offers.some((offer) => offer.label === pressed.label);
  const shown = isGone ? [...props.offers, pressed] : props.offers;

  return shown.map((offer) => (
    <OfferButton
      isDisabled={props.isDisabled || (isGone && offer === pressed)}
      key={offer.label}
      offer={offer}
      onBusy={(isBusy) => {
        if (isBusy) {
          setPressed(offer);
        }

        props.onBusy(isBusy);
      }}
      onDone={props.onDone}
      question={props.question}
    />
  ));
}
