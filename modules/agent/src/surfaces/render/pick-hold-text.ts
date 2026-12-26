import type { ActionResult } from '@heynixie/kernel';
import { match } from 'ts-pattern';

type HeldBy = NonNullable<Extract<ActionResult, { readonly kind: 'sending' }>['heldBy']>;

// Why a send that waits has not gone, as a thread reads it, or null when nothing holds it. Resuming
// nixie ends a hold on everything, so that one is the news when several apply.
export function pickHoldText(heldBy: HeldBy, ownerName: string): string | null {
  const texts = heldBy.map((hold) =>
    match(hold.reason)
      .with('kernel.restored', () => `nixie was restored from a backup and waits for ${ownerName}`)
      .with('kernel.paused', () => 'nixie is paused')
      .otherwise(() => null),
  );

  if (texts.length === 0) {
    return null;
  }

  return texts.find((text) => text !== null) ?? 'something it uses is on hold';
}
