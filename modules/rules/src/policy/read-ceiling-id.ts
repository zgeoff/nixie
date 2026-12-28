import type { WiredRead, WiredReadPort } from '@heynixie/kernel';

// Whose ask and deny rules also bind the actor, or null for nobody's.
export async function readCeilingID(
  readCeiling: WiredReadPort<[actorID: string], string | null> | undefined,
  wired: WiredRead,
  actorID: string,
): Promise<string | null> {
  const ceilingID = await readCeiling?.(wired, actorID);

  return ceilingID ?? null;
}
