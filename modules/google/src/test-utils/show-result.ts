import { createSurfaceHost, wordResult } from '@heynixie/agent/test-utils';
import type { ActionResult } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { GoogleHost } from './start-google-host.ts';

// A result in the very words that the assistant reads.
export async function showResult(
  host: Pick<GoogleHost, 'getHost'>,
  operation: string,
  result: ActionResult,
): Promise<string> {
  const capability = host.getHost().capability();

  const surfaceHost = createSurfaceHost({
    host: host.getHost().host,
    findListing: capability.findListing,
  });

  const listing = capability.findListing(operation);

  invariant(listing !== null, `${operation} is there to use`);

  const words = await wordResult(
    surfaceHost,
    {
      ownerName: 'Wren',
      readThreadNames: (_wired: unknown, threadID: string) => Promise.resolve({ other: threadID }),
    },
    { listing, result, threadID: 'home', zone: 'UTC' },
  );

  return words.text;
}
