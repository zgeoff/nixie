import type { Harness, ModelProvider } from '../../types.ts';
import { buildSendingHarness } from './build-sending-harness.ts';
import { buildGuestHarness } from './create-fake-guests.ts';
import type { GardenOptions } from './types.ts';

export function pickGardenHarness(
  options: Pick<GardenOptions, 'guests' | 'sendsBytes' | 'runsNoModel'>,
  provider: ModelProvider,
): Harness<unknown> | null {
  if (options.runsNoModel === true) {
    return null;
  }

  if (options.guests !== undefined) {
    return buildGuestHarness(provider);
  }

  return options.sendsBytes === true ? buildSendingHarness(provider) : () => provider;
}
