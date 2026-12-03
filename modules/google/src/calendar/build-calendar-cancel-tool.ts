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
import { eventInput } from './calendar-input';
import { calendarToolNames } from './calendar-tool-names';
import { collectEventDestinations } from './collect-event-destinations';
import { parseEventRef } from './parse-event-ref';
import { pickEventRefusal } from './pick-event-refusal';
import { readCalendarEvent } from './read-calendar-event';

// calendar.cancel_event and calendar.cancel_event_with_guests: cancels an event that the account
// organizes, queued. The tool without guests refuses an event that has a guest. The tool with guests
// emails each guest, and its destinations are the guests, read in `prepare`.
export function buildCalendarCancelTool(deps: GoogleDeps, withGuests: boolean): ToolDefinition {
  const name = withGuests ? calendarToolNames.cancelEventWithGuests : calendarToolNames.cancelEvent;

  return {
    name,
    description: withGuests
      ? 'Cancels an event with guests that the connected Google account organizes, and ' +
        'Google emails each guest the cancellation. Use it when {{ owner.name }} calls off a ' +
        'meeting they set up. For an event with no guests, use calendar.cancel_event. To ' +
        'decline an event that someone else organizes, use calendar.respond. It waits for ' +
        "{{ owner.name }}'s review unless an allow rule covers each guest. The result holds " +
        "the event ID when it finishes within a few seconds, and the action's ID otherwise."
      : 'Cancels an event with no guests that the connected Google account organizes, and ' +
        'emails no one. Use it to remove an entry from ' +
        "{{ owner.name }}'s calendar. For an event with guests, use " +
        'calendar.cancel_event_with_guests, and to decline an event that someone else ' +
        "organizes, use calendar.respond. It waits for {{ owner.name }}'s review unless an " +
        'allow rule covers it. The result holds the event ID when it finishes within a few ' +
        "seconds, and the action's ID otherwise.",
    input: {
      type: 'object',
      properties: { event: eventInput, connection: connectionInput },
      required: ['event'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: { event: { type: 'string' } },
      required: ['event'],
      additionalProperties: false,
    },
    declaration: withGuests
      ? calendarDeclarations.cancelEventWithGuests
      : calendarDeclarations.cancelEvent,
    execution: 'queued',
    resolveInput: makeResolveGoogleInput(deps.access, ['event']),
    prepare: async (input): Promise<Prepared | PrepareRefusal> => {
      const parsed = calendarArgumentsSchema.cancel.safeParse(input);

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

      const refusal = pickEventRefusal(read.event, { withGuests, addGuests: [], removeGuests: [] });

      if (refusal !== null) {
        return { status: 'error', message: refusal.message };
      }

      return {
        destinations: withGuests ? collectEventDestinations(read.event, []) : [],
        attachments: [buildCardAttachment(buildEventCard(read.event, {}))],
      };
    },
    run: () => Promise.resolve({ status: 'error', message: `${name} runs only queued` }),
  };
}
