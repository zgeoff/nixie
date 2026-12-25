import { readPageGuest } from '@heynixie/page-reader/test-utils';
import { readScriptGuest } from '@heynixie/script-process/test-utils';
import { match } from 'ts-pattern';
import type { GuestProgram } from '../start/open-nixie-model.ts';
import { readModelGuest } from './read-model-guest.ts';

// A sandbox program as the release build bundles it.
export function readGuestProgram(program: GuestProgram): Promise<Uint8Array<ArrayBuffer>> {
  return match(program)
    .with('model-guest', () => readModelGuest())
    .with('script-guest', () => readScriptGuest())
    .with('page-guest', () => readPageGuest())
    .exhaustive();
}
