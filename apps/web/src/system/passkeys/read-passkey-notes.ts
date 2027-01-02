import { toSettledResult } from '@zgeoff/std';
import type { ReactNode } from 'react';
import type { WebModule } from '../modules/types.ts';
import type { NixieClient } from '../types.ts';

// What each module says you may do next with a new passkey. The passkey is stored already, so a
// module that can't tell says nothing.
export async function readPasskeyNotes(
  modules: readonly WebModule<string>[],
  nixie: NixieClient,
  passkeyID: string,
): Promise<readonly ReactNode[]> {
  const read = await Promise.all(
    modules.map((module) =>
      toSettledResult(module.readPasskeyNote?.(nixie, passkeyID) ?? Promise.resolve(null)),
    ),
  );

  return read.flatMap((note) =>
    note.status === 'fulfilled' && note.value !== null ? [note.value] : [],
  );
}
