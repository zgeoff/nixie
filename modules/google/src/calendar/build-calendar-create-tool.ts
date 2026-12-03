import type { ToolDefinition } from '@heynixie/tools/definition';
import { connectionInput } from '../call/connection-input';
import { makeResolveGoogleInput } from '../call/make-resolve-google-input';
import type { GoogleDeps } from '../types';
import { calendarDeclarations } from './calendar-declarations';
import { calendarInput, endNote, startNote } from './calendar-input';
import { calendarToolNames } from './calendar-tool-names';
import { guestAddressPattern } from './constants';
import { makeResolveCreateInput } from './make-resolve-create-input';

// calendar.create_event and calendar.create_event_with_guests: one new event, queued. The tool
// without guests has no guest argument and emails no one. The tool with guests invites each guest,
// is a send, and takes its `guests` as its destinations.
export function buildCalendarCreateTool(deps: GoogleDeps, withGuests: boolean): ToolDefinition {
  return {
    name: withGuests ? calendarToolNames.createEventWithGuests : calendarToolNames.createEvent,
    description: withGuests
      ? 'Creates an event on a calendar of a connected Google account, and Google emails an ' +
        'invitation to each guest. Use it when {{ owner.name }} wants other people at the ' +
        'event. For an event with no guests, use calendar.create_event, which emails no one. ' +
        "It waits for {{ owner.name }}'s review unless an allow rule covers each guest. The " +
        'result holds the event ID and its link when it finishes within a few seconds, and the ' +
        "action's ID otherwise."
      : 'Creates an event with no guests on a calendar of a connected Google account, and ' +
        "emails no one. Use it for an entry in {{ owner.name }}'s own calendar, such as a " +
        'reminder of an appointment. For an event with guests, use ' +
        "calendar.create_event_with_guests. It waits for {{ owner.name }}'s review unless an " +
        'allow rule covers it. The result holds the event ID and its link when it finishes ' +
        "within a few seconds, and the action's ID otherwise.",
    input: {
      type: 'object',
      properties: {
        calendar: calendarInput,
        title: {
          type: 'string',
          minLength: 1,
          maxLength: 1000,
          description: 'The title of the event, such as "Dentist".',
        },
        start: { type: 'string', description: startNote },
        end: { type: 'string', description: endNote },
        location: {
          type: 'string',
          maxLength: 1000,
          description: 'Where the event is, such as "12 High St". Leave it out for none.',
        },
        description: {
          type: 'string',
          maxLength: 20_000,
          description: 'Notes on the event, up to 20,000 characters. Leave it out for none.',
        },
        ...(withGuests
          ? {
              guests: {
                type: 'array',
                items: { type: 'string', pattern: guestAddressPattern },
                minItems: 1,
                maxItems: 100,
                description:
                  'The email address of each guest, up to 100, such as ["sam@example.org"].',
              },
            }
          : {}),
        connection: connectionInput,
      },
      required: ['title', 'start', 'end', ...(withGuests ? ['guests'] : [])],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: { event: { type: 'string' }, link: { type: ['string', 'null'] } },
      required: ['event', 'link'],
      additionalProperties: false,
    },
    declaration: withGuests
      ? calendarDeclarations.createEventWithGuests
      : calendarDeclarations.createEvent,
    execution: 'queued',
    resolveInput: withGuests
      ? makeResolveCreateInput(deps)
      : makeResolveGoogleInput(deps.access, []),
    run: () =>
      Promise.resolve({
        status: 'error',
        message: `${withGuests ? calendarToolNames.createEventWithGuests : calendarToolNames.createEvent} runs only queued`,
      }),
  };
}
