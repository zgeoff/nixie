import type { Impact } from '@heynixie/kernel';

const NOWHERE = { widensAccess: false, destinations: [] } as const;

export const CALL_IMPACTS = {
  reads: { ...NOWHERE, changesData: false, undoable: true },
  changes: { ...NOWHERE, changesData: true, undoable: false },
  settles: { ...NOWHERE, changesData: true, undoable: true },
} as const satisfies Record<string, Impact>;
