import { z } from 'zod';

interface MarkSiteKnownArgs {
  readonly domain: string;
}

type RequestMark = (operation: 'markPlaceKnown', args: MarkSiteKnownArgs) => Promise<unknown>;

// Marks a site known as the card's Mark known answer does: it adds the entry, or marks the one the
// site has. The server puts a snapshot that holds it in force. Returns the short ID of the entry.
export async function markSiteKnown(request: RequestMark, domain: string): Promise<string> {
  const place = await request('markPlaceKnown', { domain });

  return z.string().min(1).parse(place);
}
