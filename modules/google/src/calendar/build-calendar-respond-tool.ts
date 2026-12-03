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
import { parseEventRef } from './parse-event-ref';
import { readCalendarEvent } from './read-calendar-event';

// calendar.respond: answers an invitation as the connected account, queued. Google emails the
// organizer, so the call is a send whose destination is the organizer, read in `prepare`. The
// organizer is the reply target, because the answer replies to their invitation.
export function buildCalendarRespondTool(deps: GoogleDeps): ToolDefinition {
  return {
    name: calendarToolNames.respond,
    description:
      'Answers an invitation to an event that someone else organizes, as a connected Google ' +
      'account, and Google emails the organizer the answer. Use it when {{ owner.name }} ' +
      'accepts or declines an invitation. It refuses an event the account is not invited ' +
      "to. It waits for {{ owner.name }}'s review unless an allow rule covers the " +
      'organizer, and an answer to the person who invited usually counts as one you may ' +
      'send. The result holds the event ID when it finishes within a few seconds, and the ' +
      "action's ID otherwise.",
    input: {
      type: 'object',
      properties: {
        event: eventInput,
        response: {
          type: 'string',
          enum: ['accepted', 'declined', 'tentative'],
          description: 'The answer: accepted to go, declined not to go, or tentative for a maybe.',
        },
        connection: connectionInput,
      },
      required: ['event', 'response'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: { event: { type: 'string' } },
      required: ['event'],
      additionalProperties: false,
    },
    declaration: calendarDeclarations.respond,
    execution: 'queued',
    resolveInput: makeResolveGoogleInput(deps.access, ['event']),
    prepare: async (input): Promise<Prepared | PrepareRefusal> => {
      const parsed = calendarArgumentsSchema.respond.safeParse(input);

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

      if (read.event.yourResponse === null) {
        return {
          status: 'error',
          message: 'NOT_INVITED: the connected account is no guest of this event',
        };
      }

      if (read.event.organizer === null) {
        return {
          status: 'error',
          message: 'NO_ORGANIZER: the event names no organizer to answer',
        };
      }

      return {
        destinations: [read.event.organizer],
        replyTargets: [read.event.organizer],
        attachments: [
          buildCardAttachment(buildEventCard(read.event, { response: parsed.data.response })),
        ],
      };
    },
    run: () =>
      Promise.resolve({
        status: 'error',
        message: `${calendarToolNames.respond} runs only queued`,
      }),
  };
}
