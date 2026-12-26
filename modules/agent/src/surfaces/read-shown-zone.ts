import type { WiredRead } from '@heynixie/kernel';
import type { WordsHost } from './types.ts';

// The zone that the caller asks for, or the user's now when it asks for none.
export function readShownZone(
  host: WordsHost,
  wired: WiredRead,
  asked: string | undefined,
): Promise<string> {
  return asked === undefined ? host.words.readZone(wired) : Promise.resolve(asked);
}
