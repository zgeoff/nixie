import { parseContact } from '@heynixie/kernel';
import type { ContactPlace } from '@heynixie/kernel';

interface WrittenOrigin {
  readonly name: string;
  readonly within: string | undefined;
}

// An origin and its range as the kernel writes a contact, so a rule and a contact that write one
// place in two ways agree. A pattern, or a name that is no origin, stays as it is but for its case.
export function normalizeOrigin(written: WrittenOrigin): ContactPlace {
  const origin = parseContact(written.name);

  const range =
    written.within === undefined
      ? null
      : parseContact({ origin: 'https://range.example', within: written.within });

  return {
    origin: origin.kind === 'parsed' ? origin.place.origin : written.name.toLowerCase(),
    within: range?.kind === 'parsed' ? range.place.within : (written.within ?? null),
  };
}
