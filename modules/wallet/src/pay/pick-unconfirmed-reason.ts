import type { FillStage } from '@heynixie/wire/computer';
import { match } from 'ts-pattern';

// Why nixie can't confirm a card fill that stopped after a value may have reached the page, by where
// the fill stopped. A page can send card details on its own, so each one stays unconfirmed.
export function pickUnconfirmedReason(stoppedAt: FillStage): string {
  return match(stoppedAt)
    .with(
      'checks',
      'typing',
      () =>
        'the fill stopped while typing the card, before it pressed pay, so the page may have sent the card details on its own',
    )
    .with(
      'click',
      () =>
        'the card was typed, and the page changed as the fill pressed pay, so the fill held the press back. The page may still have sent the card details on its own',
    )
    .with(
      'after_click',
      () =>
        'the fill pressed pay and then could not read the page, so the payment may have gone through',
    )
    .exhaustive();
}
