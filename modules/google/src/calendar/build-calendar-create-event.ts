import { SendRefusedError } from '@heynixie/kernel';
import type { Description } from '@heynixie/kernel';
import { z } from 'zod';
import { getSentAddress } from '../addresses/get-sent-address.ts';
import { accountIDInput } from '../sends/account-id-input.ts';
import { addMark } from '../sends/add-mark.ts';
import { buildGoogleChange } from '../sends/build-google-change.ts';
import { MARKS_KEY } from '../sends/constants.ts';
import { hasMark } from '../sends/has-mark.ts';
import type { ServiceDeps } from '../sends/types.ts';
import { toRefusedError } from '../wire/to-refused-error.ts';
import { buildEventsURL } from './build-events-url.ts';
import { calendarID } from './calendar-id.ts';
import { changedOutput } from './changed-output.ts';
import {
  CREATE_EFFECT,
  END_WORDS,
  GUESTS_CHANGED,
  INVITE_EFFECT,
  MOST_MARKS_CHARS,
  PRIMARY,
  START_WORDS,
} from './constants.ts';
import { EVENT_FIELD_INPUTS } from './event-field-inputs.ts';
import { findTimeFault } from './find-time-fault.ts';
import { formatCalendar } from './format-calendar.ts';
import { formatEventTime } from './format-event-time.ts';
import { isSamePeople } from './is-same-people.ts';
import { parseChangedEvent } from './parse-changed-event.ts';
import { parseGuestInput } from './parse-guest-input.ts';
import { readEvent } from './read-event.ts';
import { toCalendarID } from './to-calendar-id.ts';
import { toChangedEvent } from './to-changed-event.ts';
import type { ChangedEvent } from './to-changed-event.ts';
import { toGoogleTime } from './to-google-time.ts';
import type { EventPlace } from './types.ts';
import { writeChangedEvent } from './write-changed-event.ts';

const createInput = z.strictObject({
  accountID: accountIDInput,
  calendarID: calendarID
    .exactOptional()
    .describe(
      "The calendar to put it in, as the calendarID that calendar_list_calendars returns. Leave it out for the account's own calendar.",
    ),
  title: EVENT_FIELD_INPUTS.title.describe('What the event is called, such as Dentist.'),
  start: EVENT_FIELD_INPUTS.start.describe(START_WORDS),
  end: EVENT_FIELD_INPUTS.end.describe(END_WORDS),
  location: EVENT_FIELD_INPUTS.location
    .exactOptional()
    .describe('Where it is, such as 12 High Street. Leave it out for no place.'),
  description: EVENT_FIELD_INPUTS.description
    .exactOptional()
    .describe('Notes that every guest can read, up to 20,000 characters. Leave it out for none.'),
  guests: EVENT_FIELD_INPUTS.guests
    .exactOptional()
    .describe(
      'The address of each person to invite, up to 100, such as sam@example.org. Google emails each of them an invitation. Leave it out to invite nobody.',
    ),
});

const createPlan = z.object({
  calendarID: z.string(),
  title: z.string(),
  start: z.string(),
  end: z.string(),
  location: z.string(),
  description: z.string(),
  guests: z.array(z.string()),
});

export function buildCalendarCreateEvent(deps: ServiceDeps) {
  return buildGoogleChange(deps, {
    toolName: 'calendar_create_event',
    description:
      "Puts an event in {{ owner.name }}'s Google calendar, and returns its eventID and a link to it. Use it when {{ owner.name }} asks you to plan something or to invite people. To move or edit an event that is there already, use calendar_change_event. It makes single events, and none that repeat.",
    input: createInput,
    content: ['title', 'location', 'description'],
    output: changedOutput,
    effects: [CREATE_EFFECT, INVITE_EFFECT],
    permission: 'calendar',
    planSchema: createPlan,
    sentence: 'Create a calendar event',
    planChange: (asked) => {
      const input = asked.input;
      const ownAddress = asked.account.address;
      const guests = parseGuestInput('guests', input.guests, ownAddress);
      const fault = findTimeFault(input.start, input.end);

      if (guests.kind === 'invalid') {
        return guests;
      }

      if (fault !== null) {
        return fault;
      }

      const isInviting = guests.guests.length > 0;

      return {
        kind: 'planned',
        plan: {
          calendarID: toCalendarID(input.calendarID ?? PRIMARY, ownAddress),
          title: input.title,
          start: input.start,
          end: input.end,
          location: input.location ?? '',
          description: input.description ?? '',
          guests: [...guests.guests],
        },
        destinations: guests.guests,
        effect: isInviting ? INVITE_EFFECT : CREATE_EFFECT,
        undoable: !isInviting,
      };
    },
    describe: (asked, planned, zone) => describeNewEvent(planned.plan, asked.account.address, zone),
    attempt: async (plan, line): Promise<ChangedEvent> => {
      const place = toNewPlace(plan, line.mark);

      const made = await readMade(line, place);

      if (made !== null) {
        return made;
      }

      if (!isSamePeople(plan.guests, line.destinations)) {
        throw new SendRefusedError(GUESTS_CHANGED, { changed: 'nothing' });
      }

      const reply = await line.ask({
        url: buildEventsURL(plan.calendarID),
        method: 'POST',
        query: { sendUpdates: plan.guests.length === 0 ? 'none' : 'all' },
        json: buildInsert(plan, place.eventID, line.mark),
      });

      if (reply.kind === 'ok') {
        return parseChangedEvent(reply.body, { ...place, address: line.address }, true);
      }

      if (reply.status !== 409) {
        throw toRefusedError(reply);
      }

      // Another try of this send made it in the meantime.
      const late = await readMade(line, place);

      if (late === null) {
        // Google holds an event under this ID and doesn't show it, so it may be the one of that try.
        throw toRefusedError({ ...reply, changed: 'unknown' });
      }

      return late;
    },
    readLanded: (plan, line) => readMade(line, toNewPlace(plan, line.mark)),
    record: (tx, asked, changed) => writeChangedEvent(tx, asked.accountID, changed),
  });
}

type CreatePlan = z.infer<typeof createPlan>;

function describeNewEvent(plan: CreatePlan, address: string, zone: string): Description {
  const start = formatEventTime(plan.start, 'start', zone);
  const calendar = formatCalendar(plan.calendarID, address);
  const isInviting = plan.guests.length > 0;

  return {
    sentence: isInviting
      ? `Invite ${plan.guests.join(', ')} to "${plan.title}" on ${start}`
      : `Add "${plan.title}" on ${start} to ${calendar}`,
    fields: [
      { label: 'Title', value: plan.title, edit: { kind: 'text', path: ['title'] } },
      { label: 'Starts', value: start },
      { label: 'Ends', value: formatEventTime(plan.end, 'end', zone) },
      ...(plan.location === ''
        ? []
        : [
            {
              label: 'Place',
              value: plan.location,
              edit: { kind: 'text' as const, path: ['location'] },
            },
          ]),
      ...(plan.description === ''
        ? []
        : [
            {
              label: 'Notes',
              value: plan.description,
              edit: { kind: 'text' as const, path: ['description'] },
            },
          ]),
      ...(isInviting ? [{ label: 'Guests', value: plan.guests.join(', ') }] : []),
      { label: 'Calendar', value: calendar },
    ],
    approveLabel: isInviting ? 'Send invitations' : 'Add event',
  };
}

// The mark is made of the send's key and holds only 0 to 9 and a to f, which Google takes in an ID.
function toNewPlace(plan: CreatePlan, mark: string): EventPlace {
  return { calendarID: plan.calendarID, eventID: `e${mark}` };
}

// The event that an earlier try of this send made, or null when none did.
async function readMade(
  line: Parameters<typeof readEvent>[0] & { readonly mark: string },
  place: EventPlace,
): Promise<ChangedEvent | null> {
  const event = await readEvent(line, place);

  if (event === null) {
    return null;
  }

  if (!hasMark(event.marks, line.mark)) {
    throw new SendRefusedError('Google already has another event under the ID of this one.', {
      changed: 'nothing',
    });
  }

  return toChangedEvent(event, true);
}

function buildInsert(plan: CreatePlan, id: string, mark: string): Record<string, unknown> {
  return {
    id,
    summary: plan.title,
    start: toGoogleTime(plan.start),
    end: toGoogleTime(plan.end),
    ...(plan.location === '' ? {} : { location: plan.location }),
    ...(plan.description === '' ? {} : { description: plan.description }),
    ...(plan.guests.length === 0
      ? {}
      : { attendees: plan.guests.map((address) => ({ email: getSentAddress(address) })) }),
    extendedProperties: { private: { [MARKS_KEY]: addMark(undefined, mark, MOST_MARKS_CHARS) } },
  };
}
