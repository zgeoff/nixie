import { done } from '@heynixie/kernel';
import { parseAddress } from '@heynixie/place-form';
import { z } from 'zod';
import { accountIDInput } from '../sends/account-id-input.ts';
import { buildGoogleRead } from '../sends/build-google-read.ts';
import { pageToken } from '../sends/page-token.ts';
import type { ServiceDeps } from '../sends/types.ts';
import { accountIDSchema } from '../state/account-id-schema.ts';
import { toRefusedError } from '../wire/to-refused-error.ts';
import { buildEventsURL } from './build-events-url.ts';
import { calendarID } from './calendar-id.ts';
import { PRIMARY } from './constants.ts';
import { parseEvent } from './parse-event.ts';
import { eventID, shownEvent } from './shown-event.ts';
import { toCalendarID } from './to-calendar-id.ts';
import { toFoundEvent } from './to-found-event.ts';
import type { FoundEvent } from './to-found-event.ts';
import type { CalendarEvent } from './types.ts';
import { writeSeenEvent } from './write-seen-event.ts';

const USUAL_EVENTS = 25;

// Google can answer with an empty page that names a next one.
const MOST_PAGES = 10;

const rangeTime = z.iso.datetime({
  offset: true,
  error: 'use RFC 3339 with an offset, such as 2027-03-14T00:00:00+13:00',
});

const listInput = z.strictObject({
  accountID: accountIDInput,
  calendarID: calendarID
    .exactOptional()
    .describe(
      "The calendar to read, as the calendarID that calendar_list_calendars returns. Leave it out for the account's own calendar.",
    ),
  from: rangeTime.describe(
    'The start of the range, as RFC 3339 with an offset, such as 2027-03-14T00:00:00+13:00. An event that is still going on then is listed too.',
  ),
  to: rangeTime.describe(
    'The end of the range, in the same form, such as 2027-03-21T00:00:00+13:00.',
  ),
  query: z
    .string()
    .min(1)
    .max(1000)
    .exactOptional()
    .describe(
      'Words that an event has to hold in its title, place, notes or guests, such as dentist. Leave it out for every event.',
    ),
  limit: z
    .int()
    .min(1)
    .max(100)
    .exactOptional()
    .describe('The most events to return, from 1 to 100. Leave it out for 25.'),
  after: pageToken
    .exactOptional()
    .describe(
      'The next value of an earlier call, to go on from there. Give every other field the same value as in that call, and accountID too. Leave it out for the first events.',
    ),
});

const listOutput = z.object({
  accountID: accountIDSchema,
  events: z.array(z.object({ eventID, ...shownEvent.shape })),
  next: pageToken.nullable(),
});

const eventPage = z.object({
  accessRole: z.string().optional(),
  items: z.array(z.unknown()).default([]),
  nextPageToken: pageToken.optional(),
});

export function buildCalendarListEvents(deps: ServiceDeps) {
  return buildGoogleRead(deps, {
    toolName: 'calendar_list_events',
    description:
      'Lists the events of a Google calendar of {{ owner.name }} between two times, in the order they start, each with its eventID, title, times, place, guests and their answers. Use it to see what is on, or to find the eventID that the other calendar tools take. An event that repeats comes as one event for each time. The end of an all-day event is the day after its last day. When next is not null, call again with it as after to see more. To read the notes of an event, use calendar_read_event.',
    input: listInput,
    output: listOutput,
    permission: 'calendar',
    describe: (input) => ({
      sentence: 'List calendar events',
      fields: [
        { label: 'Calendar', value: input.calendarID ?? PRIMARY },
        { label: 'From', value: input.from },
        { label: 'To', value: input.to },
        ...(input.query === undefined ? [] : [{ label: 'Words', value: input.query }]),
      ],
    }),
    read: async (asked, line) => {
      const input = asked.input;

      const source = {
        calendarID: toCalendarID(input.calendarID ?? PRIMARY, line.address),
        address: line.address,
      };

      // oxlint-disable-next-line id-length -- the name that Google gives the parameter
      const words = input.query === undefined ? {} : { q: input.query };
      const events: FoundEvent[] = [];
      let next = input.after;

      for (let page = 0; page < MOST_PAGES; page += 1) {
        const reply = await line.ask({
          url: buildEventsURL(source.calendarID),
          query: {
            singleEvents: 'true',
            orderBy: 'startTime',
            timeMin: input.from,
            timeMax: input.to,
            maxResults: String(input.limit ?? USUAL_EVENTS),
            ...words,
            ...(next === undefined ? {} : { pageToken: next }),
          },
        });

        if (reply.kind === 'refused') {
          throw toRefusedError(reply);
        }

        const parsed = eventPage.parse(reply.body);
        const isOwner = parsed.accessRole === 'owner';

        for (const item of parsed.items) {
          const event = parseEvent(item, source);

          if (event !== null) {
            events.push(toFoundEvent(event, isOrganizedHere(event, line.address, isOwner)));
          }
        }

        next = parsed.nextPageToken;

        if (events.length > 0 || next === undefined) {
          break;
        }
      }

      return { events, next: next ?? null };
    },
    record: async (tx, asked, found) => {
      const events: z.infer<typeof listOutput>['events'] = [];

      for (const event of found.events) {
        const id = await writeSeenEvent(tx, {
          accountID: asked.accountID,
          version: event.version,
          facts: event.facts,
        });

        events.push({ eventID: eventID.parse(id), ...event.shown });
      }

      return done({ accountID: asked.accountID, events, next: found.next });
    },
  });
}

// A shared calendar is itself the organizer of its events, which are the account's when it owns the
// calendar.
function isOrganizedHere(event: CalendarEvent, address: string, isOwner: boolean): boolean {
  return (
    event.organizer !== null &&
    (event.organizer === address || (isOwner && event.organizer === parseAddress(event.calendarID)))
  );
}
