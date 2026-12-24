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

const PATTERN =
  /^(?<scheme>https?|wss?):\/\/(?<host>\[[^\]/\s]+\]|[^/\s:]+)(?::(?<port>[\d*]+))?$/u;

// A pattern keeps its port, also the usual one, because without it a host that ends in * would match
// every port.
function normalizePattern(name: string): string {
  const lower = name.toLowerCase();
  const parts = name.includes('*') ? PATTERN.exec(lower)?.groups : undefined;

  if (parts === undefined) {
    return lower;
  }

  const scheme = (parts['scheme'] ?? '').replace(/^ws/u, 'http');
  const port = parts['port'];
  const written = port === undefined ? '' : `:${/^\d+$/u.test(port) ? Number(port) : port}`;

  return `${scheme}://${normalizeHost(parts['host'] ?? '')}${written}`;
}
