import type { JsonValue } from '../core-tier/types.ts';
import type { JudgedImpact } from './types.ts';

// The contacts as an event's payload keeps them.
export function toStoredContacts(contacts: JudgedImpact['contacts']): JsonValue {
  return contacts === 'any'
    ? 'any'
    : contacts.map((contact) => ({ origin: contact.origin, within: contact.within }));
}
