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
        'the fill stopped after it began typing the card and before it pressed pay, so the page may have sent the card details on its own',
    )
    .with(
      'click',
      () =>
        'the page changed as the fill pressed pay, so the fill cancelled the press and never pressed again. The page may still have taken the card details',
    )
    .with(
      'after_click',
      () =>
        'the fill pressed pay, or was pressing it, and could not read the page after, so the payment may have gone through',
    )
    .exhaustive();
}
