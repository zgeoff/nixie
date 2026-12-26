import type { GuestScan } from '@heynixie/sandboxes';
import type { SecretsService } from '@heynixie/secrets';

type FindRequestRefusal = SecretsService['unsealing']['pageChecks']['findRequestRefusal'];

// Scans a guest's request as the standard distribution does, which a test distribution can't import.
// A value nixie knows is refused in any part of it, and a public key shape anywhere but in a page's
// own traffic. A page may send a value that nixie typed on it to the value's own site.
export function makeTestGuestScan(
  scanText: SecretsService['scanText'],
  findRequestRefusal: FindRequestRefusal,
): GuestScan {
  return (request) => {
    const options = { shapes: !request.isPage };

    const found =
      scanText(request.url, { ...options, isAddress: true }) ??
      scanText(request.headers, options) ??
      scanText(request.body, options);

    if (found === null || !request.isPage) {
      return found;
    }

    const text = `${request.url}\n${request.headers}\n${request.body}`;

    const isRefused = [text, decodeEscapes(text)].some(
      (written) => findRequestRefusal({ url: request.url, text: written }) !== null,
    );

    return isRefused ? found : null;
  };
}

const encodedRunPattern = /(?:%[0-9a-f]{2})+/giu;

// The scan reads a text decoded too, so the check of what a page may send does the same.
function decodeEscapes(text: string): string {
  return text.replaceAll(encodedRunPattern, (run) =>
    Buffer.from(run.replaceAll('%', ''), 'hex').toString('utf8'),
  );
}
