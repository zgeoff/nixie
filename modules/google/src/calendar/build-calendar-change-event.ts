import { SendRefusedError } from '@heynixie/kernel';
import type { DescriptionField } from '@heynixie/kernel';
import { pick, toExactOptional } from '@zgeoff/std';
import { z } from 'zod';
import { getSentAddress } from '../addresses/get-sent-address.ts';
import { toReachedAddress } from '../addresses/to-reached-address.ts';
import { accountIDInput } from '../sends/account-id-input.ts';
import { addMark } from '../sends/add-mark.ts';
import { buildGoogleChange } from '../sends/build-google-change.ts';
import type { AskedChange } from '../sends/build-google-change.ts';
import { MARKS_KEY } from '../sends/constants.ts';
import { hasMark } from '../sends/has-mark.ts';
import type { ServiceDeps } from '../sends/types.ts';
import { buildEventsURL } from './build-events-url.ts';
import { changedOutput } from './changed-output.ts';
import { checkReached } from './check-reached.ts';
import { collectReached } from './collect-reached.ts';
import {
  CHANGE_EFFECT,
  END_WORDS,
  EVENT_GONE,
  INVITE_EFFECT,
  MOST_MARKS_CHARS,
  START_WORDS,
} from './constants.ts';
import type { EventFacts } from './event-facts.ts';
import { EVENT_FIELD_INPUTS } from './event-field-inputs.ts';
import { eventIDInput } from './event-id-input.ts';
import { findTimeFault } from './find-time-fault.ts';
import { formatCalendar } from './format-calendar.ts';
import { formatEventTime } from './format-event-time.ts';
import { parseChangedEvent } from './parse-changed-event.ts';
import { parseEventFacts } from './parse-event-facts.ts';
import { parseGuestInput } from './parse-guest-input.ts';
import { readEvent } from './read-event.ts';
import { readIsOurs } from './read-is-ours.ts';
import { runOnLatestEvent } from './run-on-latest-event.ts';
import { toChangedEvent } from './to-changed-event.ts';
import type { ChangedEvent } from './to-changed-event.ts';
import { toGoogleTime } from './to-google-time.ts';
import { toSentEntry } from './to-sent-entry.ts';
import type { CalendarEvent } from './types.ts';
import { writeChangedEvent } from './write-changed-event.ts';

// null keeps a field as it is. It leaves the input here, so the rules judge it as a field left out.
const changeInput = z
  .strictObject({
    accountID: accountIDInput,
    eventID: eventIDInput,
    title: EVENT_FIELD_INPUTS.title
      .nullable()
      .exactOptional()
      .describe('The new title, such as Dentist. Leave it out to keep the title.'),
    start: EVENT_FIELD_INPUTS.start.nullable().exactOptional().describe(START_WORDS),
    end: EVENT_FIELD_INPUTS.end.nullable().exactOptional().describe(END_WORDS),
    location: EVENT_FIELD_INPUTS.location
      .nullable()
      .exactOptional()
      .describe(
        'The new place, such as 12 High Street, or an empty text to take the place out. Leave it out to keep it.',
      ),
    description: EVENT_FIELD_INPUTS.description
      .nullable()
      .exactOptional()
      .describe(
        'The new notes, which replace all of the old ones, or an empty text to take them out. Leave it out to keep them.',
      ),
    addGuests: EVENT_FIELD_INPUTS.guests
      .exactOptional()
      .describe('The address of each person to invite too, such as sam@example.org.'),
    removeGuests: EVENT_FIELD_INPUTS.guests
      .exactOptional()
      .describe('The address of each guest to take off the event, such as sam@example.org.'),
  })
  .transform((input) =>
    toExactOptional({
      ...input,
      title: input.title ?? undefined,
      start: input.start ?? undefined,
      end: input.end ?? undefined,
      location: input.location ?? undefined,
      description: input.description ?? undefined,
    }),
  )
  .refine((input) => (input.start === undefined) === (input.end === undefined), {
    path: ['end'],
    error: 'give start and end together',
  });

// Each field that stays is left out.
const changePlan = z.object({
  title: z.string().exactOptional(),
  start: z.string().exactOptional(),
  end: z.string().exactOptional(),
  location: z.string().exactOptional(),
  description: z.string().exactOptional(),
  addGuests: z.array(z.string()),
  removeGuests: z.array(z.string()),
  calendarID: z.string(),
  eventID: z.string(),
});

export function buildCalendarChangeEvent(deps: ServiceDeps) {
  return buildGoogleChange(deps, {
    toolName: 'calendar_change_event',
    description:
      "Changes an event in {{ owner.name }}'s Google calendar: its title, times, place, notes or guests. Use it to move an event, edit it, or add and remove guests. Google emails every guest about the change. To call an event off, use calendar_cancel_event, and to answer someone else's invitation, use calendar_respond. It changes only events that this account organizes. When the event repeats, it changes the one time that you name.",
    input: changeInput,
    content: ['title', 'location', 'description'],
    output: changedOutput,
    effects: [CHANGE_EFFECT, INVITE_EFFECT],
    permission: 'calendar',
    pickItemID: (input) => input.eventID,
    planSchema: changePlan,
    sentence: 'Change a calendar event',
    planChange,
    describe: (asked, planned, zone) => {
      const facts = parseEventFacts(asked.item);
      const what = `Change "${facts.title}" on ${formatEventTime(facts.start, 'start', zone)}`;
      const fields = listChangedFields(facts, planned.plan, asked.account.address, zone);
      const everyone = planned.destinations.join(', ');

      return everyone === ''
        ? { sentence: what, fields, approveLabel: 'Change event' }
        : { sentence: `${what} and email ${everyone}`, fields, approveLabel: 'Send changes' };
    },
    attempt: (plan, line): Promise<ChangedEvent> =>
      runOnLatestEvent(line, plan, async (event) => {
        if (event === null) {
          throw new SendRefusedError(EVENT_GONE, { changed: 'nothing' });
        }

        // An earlier try of this send went through.
        if (hasMark(event.marks, line.mark)) {
          return { kind: 'end', end: toChangedEvent(event, true) };
        }

        if (event.status === 'cancelled') {
          throw new SendRefusedError('The event was cancelled since, so nixie changed nothing.', {
            changed: 'nothing',
          });
        }

        const isOurs = await readIsOurs(line, event);

        if (!isOurs) {
          throw new SendRefusedError('Another account organizes the event now.', {
            changed: 'nothing',
          });
        }

        if (isAsAsked(event, plan)) {
          throw new SendRefusedError(
            'The event already stands as you asked, so nixie changed nothing and emailed nobody.',
            { changed: 'nothing' },
          );
        }

        const sendUpdates = checkReached(event, plan.addGuests, line);

        return {
          kind: 'write',
          write: () =>
            line.ask({
              url: buildEventsURL(plan.calendarID, plan.eventID),
              method: 'PATCH',
              query: { sendUpdates },
              headers: { 'if-match': event.etag },
              json: buildPatch(event, plan, line.mark),
            }),
          finish: (reply) =>
            parseChangedEvent(
              reply.body,
              { calendarID: plan.calendarID, address: line.address },
              true,
            ),
        };
      }),
    readLanded: async (plan, line) => {
      const event = await readEvent(line, plan);

      return event !== null && hasMark(event.marks, line.mark) ? toChangedEvent(event, true) : null;
    },
    record: (tx, asked, changed) => writeChangedEvent(tx, asked.accountID, changed),
  });
}

type ChangeInput = z.infer<typeof changeInput>;

type EventChangePlan = z.infer<typeof changePlan>;

function planChange(asked: AskedChange<ChangeInput>) {
  const input = asked.input;
  const ownAddress = asked.account.address;
  const facts = parseEventFacts(asked.item);
  const added = parseGuestInput('addGuests', input.addGuests, ownAddress);
  const removed = parseGuestInput('removeGuests', input.removeGuests, ownAddress);

  if (facts.isCancelled) {
    return { kind: 'refused', refusal: { kind: 'cancelled' } } as const;
  }

  if (!facts.isOurs) {
    return { kind: 'refused', refusal: { kind: 'not-organizer' } } as const;
  }

  if (added.kind === 'invalid') {
    return added;
  }

  if (removed.kind === 'invalid') {
    return removed;
  }

  const fault =
    input.start === undefined || input.end === undefined
      ? null
      : findTimeFault(input.start, input.end);

  if (fault !== null) {
    return fault;
  }

  const fields = pick(input, ['title', 'start', 'end', 'location', 'description']);

  if (
    Object.values(fields).every((value) => value === undefined) &&
    added.guests.length === 0 &&
    removed.guests.length === 0
  ) {
    return { kind: 'refused', refusal: { kind: 'nothing-to-change' } } as const;
  }

  // Somebody may have changed the event since nixie last saw it. So a value that the saved copy has
  // already stays in the plan, and the attempt compares it with Google's.
  const plan: EventChangePlan = {
    calendarID: facts.calendarID,
    eventID: facts.eventID,
    ...toExactOptional(fields),
    addGuests: [...added.guests],
    removeGuests: [...removed.guests],
  };

  if (facts.hasUnreadGuest) {
    return { kind: 'refused', refusal: { kind: 'unwritable-guest' } } as const;
  }

  const destinations = collectReached(facts.guests, plan.addGuests);
  const isEmailing = destinations.length > 0;

  return {
    kind: 'planned',
    plan,
    destinations,
    effect: isEmailing ? INVITE_EFFECT : CHANGE_EFFECT,
    undoable: !isEmailing,
  } as const;
}

// The event as it is, with the old and the new value of each field that changes.
function listChangedFields(
  facts: EventFacts,
  plan: EventChangePlan,
  address: string,
  zone: string,
): DescriptionField[] {
  const kept = collectReached(facts.guests, []).filter(
    (guest) => !plan.removeGuests.includes(guest),
  );

  const added = plan.addGuests.filter((guest) => !facts.guests.includes(guest));
  const place = formatChange(facts.location, plan.location ?? facts.location);

  return [
    { label: 'Title', value: formatChange(facts.title, plan.title ?? facts.title) },
    {
      label: 'Starts',
      value: formatChange(
        formatEventTime(facts.start, 'start', zone),
        formatEventTime(plan.start ?? facts.start, 'start', zone),
      ),
    },
    {
      label: 'Ends',
      value: formatChange(
        formatEventTime(facts.end, 'end', zone),
        formatEventTime(plan.end ?? facts.end, 'end', zone),
      ),
    },
    { label: 'Calendar', value: formatCalendar(facts.calendarID, address) },
    ...(place === '' ? [] : [{ label: 'Place', value: place }]),
    ...(plan.description === undefined || plan.description === facts.notes
      ? []
      : [
          { label: 'Notes before', value: facts.notes === '' ? 'none' : facts.notes },
          { label: 'Notes after', value: plan.description === '' ? 'none' : plan.description },
        ]),
    ...(added.length === 0 ? [] : [{ label: 'New guests', value: added.join(', ') }]),
    ...(plan.removeGuests.length === 0
      ? []
      : [{ label: 'Guests taken off', value: plan.removeGuests.join(', ') }]),
    ...(kept.length === 0 ? [] : [{ label: 'Guests', value: kept.join(', ') }]),
  ];
}

function formatChange(before: string, after: string): string {
  if (before === after) {
    return after;
  }

  return `${before === '' ? 'none' : before} → ${after === '' ? 'none' : after}`;
}

// Whether Google's event has every value that the plan asks for, so nobody has to hear of a change.
function isAsAsked(event: CalendarEvent, plan: EventChangePlan): boolean {
  const guests = new Set<string | null>(event.guests.map((guest) => guest.address));

  // A guest that Google left out of the list may still be on it.
  const isGuestUnsure = plan.removeGuests.length > 0 && event.isGuestLeftOut;

  return (
    !isGuestUnsure &&
    (plan.title ?? event.title) === event.title &&
    isSameTime(plan.start ?? event.start, event.start) &&
    isSameTime(plan.end ?? event.end, event.end) &&
    (plan.location ?? event.location) === event.location &&
    (plan.description ?? event.description) === event.description &&
    plan.addGuests.every((address) => guests.has(address)) &&
    !plan.removeGuests.some((address) => guests.has(address))
  );
}

// The same moment on two clocks is the same time, and a whole day is never the same as a time.
function isSameTime(left: string, right: string): boolean {
  return (
    left === right ||
    (left.includes('T') === right.includes('T') && Date.parse(left) === Date.parse(right))
  );
}

// Google takes a list of guests whole, so each entry that stays goes back as it came.
function buildPatch(
  event: CalendarEvent,
  plan: EventChangePlan,
  mark: string,
): Record<string, unknown> {
  const removed = new Set(plan.removeGuests);
  const known = new Set(event.attendees.map((entry) => toReachedAddress(entry.email)));

  const attendees = [
    ...event.attendees
      .filter((entry) => !removed.has(toReachedAddress(entry.email) ?? ''))
      .map((entry) => toSentEntry(entry)),
    ...plan.addGuests
      .filter((address) => !known.has(address))
      .map((address) => ({ email: getSentAddress(address) })),
  ];

  return {
    ...(plan.title === undefined ? {} : { summary: plan.title }),
    ...(plan.start === undefined ? {} : { start: toPatchTime(plan.start) }),
    ...(plan.end === undefined ? {} : { end: toPatchTime(plan.end) }),
    ...(plan.location === undefined ? {} : { location: plan.location }),
    ...(plan.description === undefined ? {} : { description: plan.description }),
    ...(plan.addGuests.length + plan.removeGuests.length === 0 ? {} : { attendees }),
    extendedProperties: {
      private: { [MARKS_KEY]: addMark(event.marks, mark, MOST_MARKS_CHARS) },
    },
  };
}

// Google keeps the part of a time that a change leaves out, and refuses one with a day and a moment. So
// the other part goes as null.
function toPatchTime(text: string): Record<string, string | null> {
  return { date: null, dateTime: null, ...toGoogleTime(text) };
}
