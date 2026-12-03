import type { PrepareRefusal, Prepared, ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildFailureRefusal } from '../call/build-failure-refusal';
import { connectionInput } from '../call/connection-input';
import { forgottenOutcome } from '../call/forgotten-outcome';
import { makeResolveGoogleInput } from '../call/make-resolve-google-input';
import { buildCardAttachment } from '../gmail/gmail-card';
import { readCallContext } from '../gmail/read-call-context';
import type { GoogleDeps } from '../types';
import { buildEventCard } from './build-event-card';
import { calendarArgumentsSchema } from './calendar-arguments-schema';
import { calendarDeclarations } from './calendar-declarations';
import { endNote, eventInput, startNote } from './calendar-input';
import { calendarToolNames } from './calendar-tool-names';
import { collectEventDestinations } from './collect-event-destinations';
import { collectOtherAddresses } from './collect-other-addresses';
import { guestAddressPattern } from './constants';
import { parseEventRef } from './parse-event-ref';
import { pickEventRefusal } from './pick-event-refusal';
import { readCalendarEvent } from './read-calendar-event';

const togetherNote = 'Give start and end together, or leave both out to keep the times.';

const guestList = {
  type: 'array',
  items: { type: 'string', pattern: guestAddressPattern },
  maxItems: 100,
} as const;

// calendar.change_event and calendar.change_event_with_guests: changes an event that the account
// organizes, queued. A field that is null or absent stays as it is. The tool with guests emails each
// guest and reads its destinations in `prepare`: each guest before the change and each it adds.
export function buildCalendarChangeTool(deps: GoogleDeps, withGuests: boolean): ToolDefinition {
  const name = withGuests ? calendarToolNames.changeEventWithGuests : calendarToolNames.changeEvent;

  return {
    name,
    description: withGuests
      ? 'Changes an event with guests that the connected Google account organizes, and ' +
        'Google emails each guest the change, a removed guest included. Use it to move an ' +
        'event, rename it, or add and remove guests. Read the event first with ' +
        'calendar.read_event. A field you leave out keeps its value, and you cannot clear a ' +
        "location or a description. It waits for {{ owner.name }}'s review unless an allow " +
        'rule covers each guest. The result holds the event ID and its link when it finishes ' +
        "within a few seconds, and the action's ID otherwise."
      : 'Changes an event with no guests that the connected Google account organizes, and ' +
        'emails no one. Use it to move an event or rename it. For an event with guests, or to ' +
        'add one, use calendar.change_event_with_guests. A field you leave out keeps its ' +
        'value, and you cannot clear a location or a description. It waits for ' +
        "{{ owner.name }}'s review unless an allow rule covers it. The result holds the event " +
        "ID and its link when it finishes within a few seconds, and the action's ID otherwise.",
    input: {
      type: 'object',
      properties: {
        event: eventInput,
        title: {
          type: ['string', 'null'],
          maxLength: 1000,
          description: 'The new title, such as "Dentist". Leave it out to keep the title.',
        },
        start: { type: ['string', 'null'], description: `${startNote} ${togetherNote}` },
        end: { type: ['string', 'null'], description: `${endNote} ${togetherNote}` },
        location: {
          type: ['string', 'null'],
          maxLength: 1000,
          description: 'The new location, such as "12 High St". Leave it out to keep it.',
        },
        description: {
          type: ['string', 'null'],
          maxLength: 20_000,
          description: 'The new notes, up to 20,000 characters. Leave it out to keep them.',
        },
        ...(withGuests
          ? {
              addGuests: {
                ...guestList,
                description:
                  'Email addresses to invite, up to 100, such as ["sam@example.org"]. Leave ' +
                  'it out to invite no one new.',
              },
              removeGuests: {
                ...guestList,
                description:
                  'Email addresses to take off the guest list, up to 100. Leave it out to ' +
                  'remove no one.',
              },
            }
          : {}),
        connection: connectionInput,
      },
      required: ['event'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: { event: { type: 'string' }, link: { type: ['string', 'null'] } },
      required: ['event', 'link'],
      additionalProperties: false,
    },
    declaration: withGuests
      ? calendarDeclarations.changeEventWithGuests
      : calendarDeclarations.changeEvent,
    execution: 'queued',
    resolveInput: makeResolveGoogleInput(deps.access, ['event']),
    prepare: async (input): Promise<Prepared | PrepareRefusal> => {
      const parsed = calendarArgumentsSchema.change.safeParse(input);

      if (!parsed.success) {
        return { status: 'error', message: z.prettifyError(parsed.error) };
      }

      const context = await readCallContext(deps.access, input);

      const ref = parseEventRef(parsed.data.event);

      if (context === null || ref === null) {
        return forgottenOutcome;
      }

      const read = await readCalendarEvent(deps.hosts, context, ref);

      if (read.kind !== 'event') {
        return read.kind === 'missing'
          ? { status: 'error', message: `UNKNOWN_EVENT: no event has the ID ${parsed.data.event}` }
          : buildFailureRefusal(read.failure);
      }

      const args = parsed.data;
      const addGuests = collectOtherAddresses(args.addGuests ?? [], context.account);
      const removeGuests = args.removeGuests ?? [];
      const refusal = pickEventRefusal(read.event, { withGuests, addGuests, removeGuests });

      if (refusal !== null) {
        return { status: 'error', message: refusal.message };
      }

      const isChange = [args.title, args.start, args.location, args.description].some(
        (value) => value !== undefined && value !== null,
      );

      if (!isChange && addGuests.length === 0 && removeGuests.length === 0) {
        return { status: 'error', message: 'NOTHING_TO_CHANGE: the call changes no field' };
      }

      return {
        destinations: withGuests ? collectEventDestinations(read.event, addGuests) : [],
        attachments: [
          buildCardAttachment(
            buildEventCard(read.event, {
              ...(args.title === null || args.title === undefined
                ? {}
                : { titleAfter: args.title }),
              ...(args.start === null || args.start === undefined
                ? {}
                : { startAfter: args.start }),
              ...(args.end === null || args.end === undefined ? {} : { endAfter: args.end }),
              ...(args.location === null || args.location === undefined
                ? {}
                : { locationAfter: args.location }),
              ...(args.description === null || args.description === undefined
                ? {}
                : { descriptionAfter: args.description }),
              addGuests,
              removeGuests,
            }),
          ),
        ],
      };
    },
    run: () => Promise.resolve({ status: 'error', message: `${name} runs only queued` }),
  };
}
