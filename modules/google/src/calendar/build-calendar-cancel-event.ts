import { SendRefusedError } from '@heynixie/kernel';
import { z } from 'zod';
import { accountIDInput } from '../sends/account-id-input.ts';
import { buildGoogleChange } from '../sends/build-google-change.ts';
import type { ServiceDeps } from '../sends/types.ts';
import { buildEventsURL } from './build-events-url.ts';
import { changedOutput } from './changed-output.ts';
import { checkReached } from './check-reached.ts';
import { CANCEL_EFFECT, INVITE_EFFECT } from './constants.ts';
import { eventIDInput } from './event-id-input.ts';
import { formatEventTime } from './format-event-time.ts';
import { listEventFields } from './list-event-fields.ts';
import { parseEventFacts } from './parse-event-facts.ts';
import { readEvent } from './read-event.ts';
import { readIsOurs } from './read-is-ours.ts';
import { runOnLatestEvent } from './run-on-latest-event.ts';
import { writeChangedEvent } from './write-changed-event.ts';

const cancelInput = z.strictObject({ accountID: accountIDInput, eventID: eventIDInput });
const cancelPlan = z.object({ calendarID: z.string(), eventID: z.string() });

export function buildCalendarCancelEvent(deps: ServiceDeps) {
  return buildGoogleChange(deps, {
    toolName: 'calendar_cancel_event',
    description:
      "Cancels an event in {{ owner.name }}'s Google calendar, and Google emails every guest that it is off. Use it when {{ owner.name }} calls an event off. To move it instead, use calendar_change_event, and to turn down someone else's invitation, use calendar_respond. It cancels only events that this account organizes. When the event repeats, it cancels the one time that you name. An event that is gone already counts as cancelled.",
    input: cancelInput,
    content: [],
    output: changedOutput,
    effects: [CANCEL_EFFECT, INVITE_EFFECT],
    permission: 'calendar',
    pickItemID: (input) => input.eventID,
    planSchema: cancelPlan,
    sentence: 'Cancel a calendar event',
    planChange: (asked) => {
      const facts = parseEventFacts(asked.item);

      if (facts.isCancelled) {
        return { kind: 'refused', refusal: { kind: 'cancelled' } };
      }

      if (!facts.isOurs) {
        return { kind: 'refused', refusal: { kind: 'not-organizer' } };
      }

      if (facts.hasUnreadGuest) {
        return { kind: 'refused', refusal: { kind: 'unwritable-guest' } };
      }

      const isEmailing = facts.guests.length > 0;

      return {
        kind: 'planned',
        plan: { calendarID: facts.calendarID, eventID: facts.eventID },
        destinations: facts.guests,
        effect: isEmailing ? INVITE_EFFECT : CANCEL_EFFECT,
        undoable: !isEmailing,
      };
    },
    describe: (asked, planned, zone) => {
      const facts = parseEventFacts(asked.item);
      const what = `Cancel "${facts.title}" on ${formatEventTime(facts.start, 'start', zone)}`;
      const fields = listEventFields(facts, { address: asked.account.address, zone });
      const everyone = planned.destinations.join(', ');

      return everyone === ''
        ? { sentence: what, fields, approveLabel: 'Cancel event' }
        : {
            sentence: `${what} and email ${everyone}`,
            fields: [...fields, { label: 'Guests', value: everyone }],
            approveLabel: 'Cancel and email',
          };
    },
    attempt: (plan, line): Promise<'cancelled'> =>
      runOnLatestEvent(line, plan, async (event) => {
        if (event === null || event.status === 'cancelled') {
          return { kind: 'end', end: 'cancelled' };
        }

        const isOurs = await readIsOurs(line, event);

        if (!isOurs) {
          throw new SendRefusedError('Another account organizes the event now.', {
            changed: 'nothing',
          });
        }

        const sendUpdates = checkReached(event, [], line);

        return {
          kind: 'write',
          write: () =>
            line.ask({
              url: buildEventsURL(plan.calendarID, plan.eventID),
              method: 'DELETE',
              query: { sendUpdates },
              headers: { 'if-match': event.etag },
            }),
          finish: () => 'cancelled',

          // Somebody cancelled it in between.
          finishRefused: (status) => (status === 404 || status === 410 ? 'cancelled' : null),
        };
      }),
    readLanded: async (plan, line) => {
      const event = await readEvent(line, plan);

      return event === null || event.status === 'cancelled' ? 'cancelled' : null;
    },
    record: (tx, asked) =>
      writeChangedEvent(tx, asked.accountID, {
        version: 'cancelled',
        facts: { ...parseEventFacts(asked.item), isCancelled: true },
        link: null,
      }),
  });
}
