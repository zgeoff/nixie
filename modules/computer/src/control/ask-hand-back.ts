import type { GuestConnection } from '../session/types.ts';
import type { HandBackRead } from './write-hand-back.ts';

export async function askHandBack(
  guest: Pick<GuestConnection, 'ask'>,
  signal: AbortSignal,
): Promise<HandBackRead> {
  const reply = await guest.ask({ kind: 'hand-back' }, { signal });

  if (reply.kind !== 'handed-back') {
    throw new Error(`the desktop answered hand-back with ${reply.kind}`);
  }

  return reply;
}
