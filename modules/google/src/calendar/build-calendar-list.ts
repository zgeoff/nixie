import { done, field } from '@heynixie/kernel';
import { z } from 'zod';
import { APIS_ORIGIN } from '../constants.ts';
import { accountIDInput } from '../sends/account-id-input.ts';
import { buildGoogleRead } from '../sends/build-google-read.ts';
import type { ServiceDeps } from '../sends/types.ts';
import { accountIDSchema } from '../state/account-id-schema.ts';
import { toRefusedError } from '../wire/to-refused-error.ts';
import { calendarID } from './calendar-id.ts';
import { toCalendarID } from './to-calendar-id.ts';

const listInput = z.strictObject({ accountID: accountIDInput });
const access = z.enum(['freeBusyReader', 'reader', 'writer', 'owner']);

const listedCalendar = z.object({
  calendarID,
  name: field.outsideText(),
  access,
  timeZone: field.outsideText(),
});

const listOutput = z.object({
  accountID: accountIDSchema,
  calendars: z.array(listedCalendar),
  hasMore: z.boolean(),
});

const optionalText = z.string().optional();

const calendarPage = z.object({
  items: z.array(z.unknown()).default([]),
  nextPageToken: optionalText,
});

const MOST_PAGES = 5;

export function buildCalendarList(deps: ServiceDeps) {
  return buildGoogleRead(deps, {
    toolName: 'calendar_list_calendars',
    description:
      "Lists the calendars in a Google account of {{ owner.name }}, each with its calendarID, name, time zone and what the account may do in it. Use it to find the calendarID of a calendar other than the account's own one, which is always primary. To see what is on a calendar, use calendar_list_events.",
    input: listInput,
    output: listOutput,
    permission: 'calendar-list',
    describe: () => ({ sentence: 'List the calendars', fields: [] }),
    read: async (_asked, line) => {
      const calendars: z.infer<typeof listedCalendar>[] = [];
      let next: string | undefined;

      for (let page = 0; page < MOST_PAGES; page += 1) {
        const reply = await line.ask({
          url: `${APIS_ORIGIN}/calendar/v3/users/me/calendarList`,
          query: { maxResults: '250', ...(next === undefined ? {} : { pageToken: next }) },
        });

        if (reply.kind === 'refused') {
          throw toRefusedError(reply);
        }

        const parsed = calendarPage.parse(reply.body);

        calendars.push(
          ...parsed.items.flatMap((item) => toListedCalendar(item, line.address) ?? []),
        );

        next = parsed.nextPageToken;

        if (next === undefined) {
          break;
        }
      }

      return { calendars, hasMore: next !== undefined };
    },
    record: (_tx, asked, found) => Promise.resolve(done({ accountID: asked.accountID, ...found })),
  });
}

const calendarEntry = z.object({
  id: z.string(),
  summary: optionalText,
  summaryOverride: optionalText,
  timeZone: optionalText,
  accessRole: z.string(),
});

// null for one that nixie couldn't name in a request.
function toListedCalendar(item: unknown, address: string): z.infer<typeof listedCalendar> | null {
  const entry = calendarEntry.safeParse(item).data;

  const listed = listedCalendar.safeParse({
    calendarID: toCalendarID(entry?.id ?? '', address),
    name: entry?.summaryOverride ?? entry?.summary ?? '',
    access: entry?.accessRole,
    timeZone: entry?.timeZone ?? '',
  });

  return listed.data ?? null;
}
