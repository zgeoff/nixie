import type { SurfaceHost } from '@heynixie/agent';
import type { WiredRead } from '@heynixie/kernel';

// The zone that the caller asks for, or the user's now when it asks for none.
export function readShownZone(
  host: SurfaceHost,
  wired: WiredRead,
  asked: string | undefined,
): Promise<string> {
  return asked === undefined ? host.words.readZone(wired) : Promise.resolve(asked);
}
