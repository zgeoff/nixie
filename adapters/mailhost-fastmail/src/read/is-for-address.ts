import { DELIVERED_TO } from '../jmap/jmap-schemas.ts';
import type { Email } from '../jmap/jmap-schemas.ts';

type Addressed = Pick<Email, 'to' | 'cc' | typeof DELIVERED_TO>;

// Whether a mail came to this address, of an inbox that others can share. A delivered-to header decides,
// even for a Bcc. Without one, a mail that names another identity alone is that identity's.
export function isForAddress(
  email: Addressed,
  address: string,
  others: readonly string[],
): boolean {
  const delivered = (email[DELIVERED_TO] ?? []).map((entry) =>
    entry.replaceAll(/[<>\s]/gu, '').toLowerCase(),
  );

  if (delivered.length > 0) {
    return delivered.includes(address);
  }

  const named = [...(email.to ?? []), ...(email.cc ?? [])].map((entry) =>
    entry.email.toLowerCase(),
  );

  return named.includes(address) || !named.some((entry) => others.includes(entry));
}
