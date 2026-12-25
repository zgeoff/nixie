import type { ArrivedMatch } from './text-offers.ts';

// What a wait asks for, in words a person reads, such as a text from Garden Club with 'code' in it.
export function formatArrivedMatch(match: ArrivedMatch): string {
  const from = match.from === undefined ? '' : ` from ${match.from.join(' or ')}`;
  const body = match.body === undefined ? '' : ` with '${match.body}' in it`;

  return `a text${from}${body}`;
}
