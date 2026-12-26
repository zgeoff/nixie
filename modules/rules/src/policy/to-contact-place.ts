import type { ContactPlace } from '@heynixie/kernel';
import type { RuledPlace } from '../types.ts';

// A contact as a rule names it: its host alone when that says everything, and its origin otherwise.
export function toContactPlace(contact: ContactPlace): RuledPlace {
  const host = new URL(contact.origin).hostname;

  if (contact.within === null && contact.origin === `https://${host}`) {
    return { kind: 'host', id: host };
  }

  return {
    kind: 'origin',
    id: contact.origin,
    ...(contact.within === null ? {} : { within: contact.within }),
  };
}
