import { match } from 'ts-pattern';
import type { ListedPlace } from './types.ts';

// What the list says under a place: its kind, how nixie treats it, and who added it.
export function formatPlaceFacts(place: ListedPlace): string {
  return [formatKind(place.kind), formatLevel(place.level), formatAddedBy(place.addedBy)]
    .filter((part) => part !== null)
    .join(' · ');
}

function formatKind(kind: ListedPlace['kind']): string {
  return match(kind)
    .with('site', () => 'Site')
    .with('address', () => 'Email address')
    .with('mail-domain', () => 'Mail domain')
    .with('number', () => 'Phone number')
    .exhaustive();
}

function formatLevel(level: ListedPlace['level']): string {
  return match(level)
    .with('yours', () => 'Your own')
    .with('known', () => 'Known')
    .with('blocked', () => 'Blocked')
    .exhaustive();
}

function formatAddedBy(addedBy: ListedPlace['addedBy']): string | null {
  return match(addedBy)
    .with('you', () => 'Added by you')
    .with('card', () => 'Added from a card')
    .with('proposal', () => 'Proposed by the assistant')
    .with(undefined, () => null)
    .exhaustive();
}
