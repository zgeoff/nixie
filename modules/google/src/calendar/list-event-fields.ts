import type { DescriptionField } from '@heynixie/kernel';
import type { EventFacts } from './event-facts.ts';
import { formatCalendar } from './format-calendar.ts';
import { formatEventTime } from './format-event-time.ts';

interface CardPlace {
  // The account's own address.
  readonly address: string;

  // The zone whose clock the times are on.
  readonly zone: string;
}

// What a card shows of an event that is there already.
export function listEventFields(
  facts: Pick<EventFacts, 'calendarID' | 'end' | 'location' | 'start' | 'title'>,
  card: CardPlace,
): DescriptionField[] {
  return [
    { label: 'Title', value: facts.title },
    { label: 'Starts', value: formatEventTime(facts.start, 'start', card.zone) },
    { label: 'Ends', value: formatEventTime(facts.end, 'end', card.zone) },
    { label: 'Calendar', value: formatCalendar(facts.calendarID, card.address) },
    ...(facts.location === '' ? [] : [{ label: 'Place', value: facts.location }]),
  ];
}
