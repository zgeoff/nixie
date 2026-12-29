import { z } from 'zod';

export function pickSourceWithin(url: URL, within: string | undefined): string | undefined {
  const host = url.hostname;

  return within ?? (isPrivateIPv4(host) ? `${host}/32` : undefined);
}

const ipv4 = z.ipv4();

function isPrivateIPv4(host: string): boolean {
  if (!ipv4.safeParse(host).success) {
    return false;
  }

  const [first, second = 0] = host.split('.').map(Number);

  return (
    first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168)
  );
}
