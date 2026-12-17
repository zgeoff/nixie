import { cardLimits } from '@heynixie/contract';
import type { CallCard } from '@heynixie/core';

export interface ShownCard {
  sentence: string;
  fields: { label: string; value: string }[];
  approveLabel: string;
  canApprove?: false;
}

// Cuts every text on a card to the contract's limits, so no feature can put a whole raw input on
// one. The state the card was drawn from stays off.
export function clampCard(card: CallCard): ShownCard {
  return {
    sentence: cutText(card.sentence, cardLimits.sentence),
    fields: card.fields.slice(0, cardLimits.fields).map((field) => ({
      label: cutText(field.label, cardLimits.label),
      value: cutText(field.value, cardLimits.value),
    })),
    approveLabel: cutText(card.approveLabel, cardLimits.approveLabel),
    ...(card.canApprove === false ? { canApprove: false } : {}),
  };
}

const HIGH_SURROGATES = { first: 0xd8_00, last: 0xdb_ff };

// The limit counts UTF-16 units, as the contract's check does, and a cut never leaves half of a
// character that takes two.
function cutText(text: string, limit: number): string {
  if (text.length <= limit) {
    return text;
  }

  const kept = text.slice(0, limit - 1);
  const lastUnit = kept.codePointAt(kept.length - 1) ?? 0;
  const isSplit = lastUnit >= HIGH_SURROGATES.first && lastUnit <= HIGH_SURROGATES.last;

  return `${isSplit ? kept.slice(0, -1) : kept}…`;
}
