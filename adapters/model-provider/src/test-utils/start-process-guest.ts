import type { GuestChannel } from '../host/sandbox-model-provider.ts';
import { spawnProcessGuest } from './spawn-process-guest.ts';

// The channel of the real guest entry in a local process, as a sandbox's spawn gives it.
export function startProcessGuest(
  env: Readonly<Record<string, string>>,
  cwd?: string,
): Promise<GuestChannel> {
  return Promise.resolve(spawnProcessGuest({ env, ...(cwd === undefined ? {} : { cwd }) }).channel);
}
