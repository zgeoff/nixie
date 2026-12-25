import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import type { PlacesOptions, PlacesScope } from '../types.ts';

interface AskedTx extends Pick<ReadTx<PlacesScope>, 'wired'> {
  readonly action: Pick<ActionOrigin, 'actor'>;
}

// Whether a change comes from your page while the assistant acts in a browser, which could be showing
// that page.
export async function readIsPageClosed(
  tx: AskedTx,
  options: Pick<PlacesOptions, 'isYou' | 'readIsActing'>,
): Promise<boolean> {
  return options.isYou(tx.action.actor) && (await options.readIsActing?.(tx.wired)) === true;
}
