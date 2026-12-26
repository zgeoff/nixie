import { SendRefusedError } from '@heynixie/kernel';
import { z } from 'zod';
import { accountIDInput } from '../sends/account-id-input.ts';
import { buildGoogleChange } from '../sends/build-google-change.ts';
import type { ServiceDeps } from '../sends/types.ts';
import { buildAnswer } from './build-answer.ts';
import { buildEventsURL } from './build-events-url.ts';
import { changedOutput } from './changed-output.ts';
import { EVENT_GONE, INVITE_EFFECT, PRIMARY } from './constants.ts';
import { eventIDInput } from './event-id-input.ts';
import { formatEventTime } from './format-event-time.ts';
import { isSamePeople } from './is-same-people.ts';
import { listEventFields } from './list-event-fields.ts';
import { parseChangedEvent } from './parse-changed-event.ts';
import { parseEventFacts } from './parse-event-facts.ts';
import { readEvent } from './read-event.ts';
import { runOnLatestEvent } from './run-on-latest-event.ts';
import { toChangedEvent } from './to-changed-event.ts';
import type { ChangedEvent } from './to-changed-event.ts';
import { writeChangedEvent } from './write-changed-event.ts';

const answer = z.enum(['accepted', 'declined', 'tentative']);

const respondInput = z.strictObject({
  accountID: accountIDInput,
  eventID: eventIDInput,
  answer: answer.describe('The answer to give, where tentative means maybe.'),
});

const respondPlan = z.object({ calendarID: z.string(), eventID: z.string(), answer });

const ANSWER_WORDS = {
  accepted: 'accepted',
  declined: 'declined',
  tentative: 'tentatively accepted',
} as const;

export function buildCalendarRespond(deps: ServiceDeps) {
  return buildGoogleChange(deps, {
    toolName: 'calendar_respond',
    description:
      "Answers an invitation in {{ owner.name }}'s Google calendar, and Google emails the answer to the organizer. Use it when {{ owner.name }} says whether they are coming. It answers only on the account's own calendar. To call off an event that this account organizes, use calendar_cancel_event.",
    input: respondInput,
    content: [],
    output: changedOutput,
    effects: [INVITE_EFFECT],
    permission: 'calendar',
    pickItemID: (input) => input.eventID,
    planSchema: respondPlan,
    sentence: 'Answer an invitation',
    planChange: (asked) => {
      const facts = parseEventFacts(asked.item);

      if (facts.isCancelled) {
        return { kind: 'refused', refusal: { kind: 'cancelled' } };
      }

      if (!facts.isInvited) {
        return { kind: 'refused', refusal: { kind: 'not-invited' } };
      }

      // Google sends the answer as the person whose calendar holds the event.
      if (facts.calendarID !== PRIMARY) {
        return { kind: 'refused', refusal: { kind: 'other-calendar' } };
      }

      return facts.organizer === null
        ? { kind: 'refused', refusal: { kind: 'no-organizer' } }
        : {
            kind: 'planned',
            plan: {
              calendarID: facts.calendarID,
              eventID: facts.eventID,
              answer: asked.input.answer,
            },
            destinations: [facts.organizer],
            ...(facts.organizer === asked.account.address ? { isEmailing: false } : {}),
            effect: INVITE_EFFECT,
            undoable: false,
          };
    },
    describe: (asked, planned, zone) => {
      const facts = parseEventFacts(asked.item);
      const organizer = planned.destinations.join(', ');
      const start = formatEventTime(facts.start, 'start', zone);
      const tells = planned.isEmailing === false ? 'Note that' : `Tell ${organizer}`;

      return {
        sentence: `${tells} you ${ANSWER_WORDS[planned.plan.answer]} "${facts.title}" on ${start}`,
        fields: [
          ...listEventFields(facts, { address: asked.account.address, zone }),
          ...(facts.guests.length === 0
            ? []
            : [{ label: 'Guests', value: facts.guests.join(', ') }]),
          { label: 'Organizer', value: organizer },
        ],
        approveLabel: 'Send response',
      };
    },
    attempt: (plan, line): Promise<ChangedEvent> =>
      runOnLatestEvent(line, plan, (event) => {
        if (event === null) {
          throw new SendRefusedError(EVENT_GONE, { changed: 'nothing' });
        }

        const isOurs = event.organizer === line.address;

        if (event.ownAnswer === plan.answer) {
          return { kind: 'end', end: toChangedEvent(event, isOurs) };
        }

        if (event.status === 'cancelled') {
          throw new SendRefusedError('The event was cancelled since, so nixie sent no answer.', {
            changed: 'nothing',
          });
        }

        if (event.ownAnswer === null) {
          throw new SendRefusedError('This account is no guest of the event any more.', {
            changed: 'nothing',
          });
        }

        if (event.organizer === null || !isSamePeople([event.organizer], line.destinations)) {
          throw new SendRefusedError(
            'Another person organizes the event now, so nixie sent no answer. Read the event again with calendar_read_event, then ask again.',
            { changed: 'nothing' },
          );
        }

        return {
          kind: 'write',
          write: () =>
            line.ask({
              url: buildEventsURL(plan.calendarID, plan.eventID),
              method: 'PATCH',

              // Google emails an organizer's own change to every guest, and none of them was checked.
              query: { sendUpdates: isOurs ? 'none' : 'all' },
              headers: { 'if-match': event.etag },
              json: buildAnswer(event, line.address, plan.answer),
            }),
          finish: (reply) =>
            parseChangedEvent(
              reply.body,
              { calendarID: plan.calendarID, address: line.address },
              isOurs,
            ),
        };
      }),
    readLanded: async (plan, line) => {
      const event = await readEvent(line, plan);

      return event !== null && event.ownAnswer === plan.answer
        ? toChangedEvent(event, event.organizer === line.address)
        : null;
    },
    record: (tx, asked, changed) => writeChangedEvent(tx, asked.accountID, changed),
  });
}
