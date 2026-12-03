import { readRunningCall } from '@heynixie/calls';
import type { Kysely } from 'kysely';

export async function probeCallLive(db: Kysely<unknown>): Promise<boolean> {
  const call = await readRunningCall(db);

  return call?.state === 'live';
}
