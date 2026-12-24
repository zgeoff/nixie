import { readScriptGuest } from '@heynixie/script-process/test-utils';
import type { GuestProgram } from '../start/open-nixie-model.ts';
import { readModelGuest } from './read-model-guest.ts';

// A sandbox program as the release build bundles it.
export function readGuestProgram(program: GuestProgram): Promise<Uint8Array<ArrayBuffer>> {
  return program === 'model-guest' ? readModelGuest() : readScriptGuest();
}
