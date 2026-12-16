import type { PresentedHold } from '@heynixie/api';
import type { Hold } from '@heynixie/core';
import { presentNixieHold } from '../build-nixie-features.ts';
import type { CardReader } from '../build-nixie-features.ts';

// A card drawn while nixie stops reads nothing, so the API answers STOPPED for it instead of
// taking it for a card that changed.
export async function presentWatchingStop(owner: CardReader, hold: Hold): Promise<PresentedHold> {
  let isStopping = false;

  const watched: CardReader = {
    call: async (operation, input) => {
      const result = await owner.call(operation, input);

      isStopping ||= result.kind === 'stopped';

      return result;
    },
  };

  const card = await presentNixieHold(hold, watched);

  return isStopping ? { kind: 'stopped' } : { kind: 'card', card };
}
