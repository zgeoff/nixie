import type { GuestScan } from '@heynixie/sandboxes';
import type { secrets } from '@heynixie/secrets';

type ScanText = ReturnType<typeof secrets.create>['scanText'];

// What keeps a guest's request in: a value nixie knows, in any part of it. The public shapes of keys
// count too, except in a page's own traffic, which matches them by chance.
export function makeGuestScan(scanText: ScanText): GuestScan {
  return (request) => {
    const options = { shapes: !request.isPage };

    return (
      scanText(request.url, { ...options, isAddress: true }) ??
      scanText(request.headers, options) ??
      scanText(request.body, options)
    );
  };
}
