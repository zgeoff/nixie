import type { OperationCall } from '../modules/types.ts';
import { pickField } from '../utils/pick-field.ts';
import type { Question } from './types.ts';

// One operation with its input, and what its button says, such as Mark shop.example known.
export type CardOffer = OperationCall & { readonly label: string };

// What else the card can do about the action, exactly as nixie offered it. A card that you can't
// approve offers nothing, because each offer approves it afterwards.
export function collectCardOffers(question: Question): readonly CardOffer[] {
  const reason = question.reason;
  const detail = reason.kind === 'ruling' ? reason.reason.detail : undefined;
  const offers = pickField(detail, 'offers');
  const isApprovable = question.choices.some((choice) => choice.choice === 'approve');

  return isApprovable && Array.isArray(offers) ? offers.filter((offer) => isCardOffer(offer)) : [];
}

// nixie refuses a name that it has no operation for, so any text will do here.
function isCardOffer(offer: unknown): offer is CardOffer {
  return (
    typeof pickField(offer, 'label') === 'string' &&
    typeof pickField(offer, 'operation') === 'string' &&
    pickField(offer, 'input') !== undefined
  );
}
