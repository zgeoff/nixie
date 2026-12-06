import { boundedText, defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { connectionInput } from '../call/connection-input';
import { makeResolveGoogleInput } from '../call/make-resolve-google-input';
import type { GoogleDeps } from '../types';
import { calendarDeclarations } from './calendar-declarations';
import { calendarInput, endNote, startNote } from './calendar-input';
import { calendarToolNames } from './calendar-tool-names';
import { guestAddressPattern } from './constants';
import { makeResolveCreateInput } from './make-resolve-create-input';

const guestAddress = z.string().regex(new RegExp(guestAddressPattern, 'u'));

// calendar.create_event and calendar.create_event_with_guests: one new event, queued. The tool
// without guests has no guest argument and emails no one. The tool with guests invites each guest,
// is a send, and takes its `guests` as its destinations.
export function buildCalendarCreateTool(deps: GoogleDeps, withGuests: boolean): ToolDefinition {
  const inputSchema = z.strictObject({
    calendar: calendarInput.exactOptional(),
    title: boundedText({ minLength: 1, maxLength: 1000 }).describe(
      'The title of the event, such as "Dentist".',
    ),
    start: z.string().describe(startNote),
    end: z.string().describe(endNote),
    location: boundedText({ maxLength: 1000 })
      .exactOptional()
      .describe('Where the event is, such as "12 High St". Leave it out for none.'),
    description: boundedText({ maxLength: 20_000 })
      .exactOptional()
      .describe('Notes on the event, up to 20,000 characters. Leave it out for none.'),
    ...(withGuests
      ? {
          guests: z
            .array(guestAddress)
            .min(1)
            .max(100)
            .describe('The email address of each guest, up to 100, such as ["sam@example.org"].'),
        }
      : {}),
    connection: connectionInput.exactOptional(),
  });

  return defineTool({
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
    input: inputSchema,
    output: z.strictObject({ event: z.string(), link: z.string().nullable() }),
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
  });
}
