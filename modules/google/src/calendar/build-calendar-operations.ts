import type { ServiceDeps } from '../sends/types.ts';
import { buildCalendarCancelEvent } from './build-calendar-cancel-event.ts';
import { buildCalendarChangeEvent } from './build-calendar-change-event.ts';
import { buildCalendarCreateEvent } from './build-calendar-create-event.ts';
import { buildCalendarListEvents } from './build-calendar-list-events.ts';
import { buildCalendarList } from './build-calendar-list.ts';
import { buildCalendarReadEvent } from './build-calendar-read-event.ts';
import { buildCalendarRespond } from './build-calendar-respond.ts';

export function buildCalendarOperations(deps: ServiceDeps) {
  return {
    'google.calendar-list': buildCalendarList(deps),
    'google.calendar-list-events': buildCalendarListEvents(deps),
    'google.calendar-read-event': buildCalendarReadEvent(deps),
    'google.calendar-create-event': buildCalendarCreateEvent(deps),
    'google.calendar-change-event': buildCalendarChangeEvent(deps),
    'google.calendar-cancel-event': buildCalendarCancelEvent(deps),
    'google.calendar-respond': buildCalendarRespond(deps),
  };
}
