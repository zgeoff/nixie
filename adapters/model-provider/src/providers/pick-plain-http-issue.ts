import { isIP } from 'node:net';

export interface ModelPlace {
  readonly baseURL: string;

  // The private range that the address resolves in, such as 192.168.1.20/32.
  readonly within: string | undefined;
  readonly hasKey: boolean;
}

const LOOPBACK_PATTERN = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/u;

// Why a model at home may not answer over plain http there, or null. A loopback origin has no range,
// and the deployment lists it with nixie's own machine.
export function pickPlainHTTPIssue(place: ModelPlace): string | null {
  const url = new URL(place.baseURL);

  if (url.protocol !== 'http:' || LOOPBACK_PATTERN.test(url.hostname)) {
    return null;
  }

  if (place.within === undefined) {
    return 'the model at home answers over plain http, so set within to its private range';
  }

  return place.hasKey && !isOneAddress(place.within)
    ? "the model at home takes its key over plain http, so set within to the server's one address, such as 192.168.1.20/32"
    : null;
}

// In a wider range, home DNS could name another machine.
function isOneAddress(within: string): boolean {
  const [address = '', bits] = within.split('/');

  return bits === (isIP(address) === 6 ? '128' : '32');
}
