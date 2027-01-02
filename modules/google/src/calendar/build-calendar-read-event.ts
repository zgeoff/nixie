import { SendRefusedError, done, field } from '@heynixie/kernel';
import { z } from 'zod';
import { accountIDInput } from '../sends/account-id-input.ts';
import { buildGoogleRead } from '../sends/build-google-read.ts';
import type { ServiceDeps } from '../sends/types.ts';
import { accountIDSchema } from '../state/account-id-schema.ts';
import { EVENT_GONE } from './constants.ts';
import { eventIDInput } from './event-id-input.ts';
import { parseEventFacts } from './parse-event-facts.ts';
import { readEvent } from './read-event.ts';
import { readIsOurs } from './read-is-ours.ts';
import { eventID, shownEvent } from './shown-event.ts';
import { toFoundEvent } from './to-found-event.ts';
import { writeSeenEvent } from './write-seen-event.ts';

const MOST_NOTES = 20_000;
const readInput = z.strictObject({ accountID: accountIDInput, eventID: eventIDInput });

const readOutput = z.object({
  accountID: accountIDSchema,
  eventID,
  ...shownEvent.shape,
  notes: field.outsideText(),
  isNotesCut: z.boolean(),
});

export function buildCalendarReadEvent(deps: ServiceDeps) {
  return buildGoogleRead(deps, {
    toolName: 'calendar_read_event',
    description:
      "Reads one event of {{ owner.name }}'s Google calendar as it is now, with its notes, guests and their answers. Use it when you need the notes, or when another calendar tool says that the event changed. To find an event, use calendar_list_events. Notes longer than 20,000 characters are cut, and isNotesCut then says so.",
    input: readInput,
    output: readOutput,
    permission: 'calendar',
    pickItemID: (input) => input.eventID,
    describe: (_input, item) => ({
      sentence: 'Read a calendar event',
      fields: item === null ? [] : [{ label: 'Event', value: parseEventFacts(item).title }],
    }),
    read: async (asked, line) => {
      const event = await readEvent(line, parseEventFacts(asked.item));

      if (event === null) {
        throw new SendRefusedError(EVENT_GONE, { changed: 'nothing' });
      }

      const isOurs = await readIsOurs(line, event);

      return {
        ...toFoundEvent(event, isOurs),
        notes: event.description.slice(0, MOST_NOTES),
        isNotesCut: event.description.length > MOST_NOTES,
      };
    },
    record: async (tx, asked, found) => {
      const id = await writeSeenEvent(tx, {
        accountID: asked.accountID,
        version: found.version,
        facts: found.facts,
      });

      return done({
        accountID: asked.accountID,
        eventID: eventID.parse(id),
        ...found.shown,
        notes: found.notes,
        isNotesCut: found.isNotesCut,
      });
    },
  });
}
