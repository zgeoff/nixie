import type { FillReport } from '@heynixie/secrets';
import type { Refused } from './wallet-refusal.ts';
import { refuseWallet } from './wallet-refusal.ts';

// Why a fill that typed nothing stopped.
export function buildStopRefusal(
  at: Extract<FillReport, { readonly kind: 'stopped' }>['at'],
): Refused {
  if (at.kind === 'expect') {
    return refuseWallet(
      'total-changed',
      'The total on the page changed after you read it, so nothing was typed and nothing was charged. Read the page again and ask again.',
    );
  }

  return refuseWallet(
    'page-changed',
    `${at.kind === 'site' ? 'The tab shows another site than the one that this was asked for' : 'The page changed since the view that this was asked for'}, so nothing was typed and nothing was charged. Read the page again and ask again.`,
  );
}
