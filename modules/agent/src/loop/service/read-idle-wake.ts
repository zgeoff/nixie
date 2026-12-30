import type { WiredRead } from '@heynixie/kernel';
import type { IdleWake } from '../../types.ts';

// The idle wake that the thread gets now, or undefined for none.
export async function readIdleWake(
  wired: WiredRead,
  idleWake: IdleWake | undefined,
  threadID: string,
): Promise<IdleWake | undefined> {
  const isFor = await (idleWake?.readIsFor?.(wired, threadID) ?? true);

  return isFor ? idleWake : undefined;
}
