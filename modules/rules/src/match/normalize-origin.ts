import { parseContact } from '@heynixie/kernel';
import type { ContactPlace } from '@heynixie/kernel';
import { normalizeHost } from './normalize-host.ts';

interface WrittenOrigin {
  readonly name: string;
  readonly within: string | undefined;
}

// An origin and its range as the kernel writes a contact, so a rule and a contact that write one
// place in two ways agree. A pattern has its host written as a request carries it, and a name that is
// no origin stays as it is but for its case.
export function normalizeOrigin(written: WrittenOrigin): ContactPlace {
  const origin = parseContact(written.name);

  const range =
    written.within === undefined
      ? null
      : parseContact({ origin: 'https://range.example', within: written.within });

  return {
    origin: origin.kind === 'parsed' ? origin.place.origin : normalizePattern(written.name),
    within: range?.kind === 'parsed' ? range.place.within : (written.within ?? null),
  };
}

const PATTERN = /^(?<scheme>https?):\/\/(?<host>[^/\s:]+)(?::(?<port>[\d*]+))?$/u;

function normalizePattern(name: string): string {
  const lower = name.toLowerCase();
  const parts = name.includes('*') ? PATTERN.exec(lower)?.groups : undefined;

  if (parts === undefined) {
    return lower;
  }

  const port = parts['port'];

  // Without its port, a host that ends in * would match every port.
  const isOpenEnded = parts['host']?.endsWith('*') === true;
  const usual = parts['scheme'] === 'https' ? '443' : '80';
  const site = `${parts['scheme']}://${normalizeHost(parts['host'] ?? '')}`;

  return port === undefined || (port === usual && !isOpenEnded) ? site : `${site}:${port}`;
}
