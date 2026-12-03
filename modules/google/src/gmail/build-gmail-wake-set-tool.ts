import type { ToolDefinition } from '@heynixie/tools/definition';
import { connectionInput } from '../call/connection-input';
import { gmailDeclarations } from './gmail-declarations';
import { gmailToolNames } from './gmail-tool-names';
import { makeResolveGmailWakeInput } from './make-resolve-gmail-wake-input';
import type { GmailDeps } from './types';

const durationPattern = '^[1-9][0-9]*(ms|s|m|h|d)$';
const addressPattern = String.raw`^(@[^@\s]+\.[^@\s]+|[^@\s]+@[^@\s]+\.[^@\s]+)$`;

// gmail.wake_set: a wake rule on a connected Gmail account, as a call under policy that asks by
// default. Gmail stays at Google, so a rule keeps nothing of a mail that it does not match.
export function buildGmailWakeSetTool(deps: GmailDeps): ToolDefinition {
  return {
    name: gmailToolNames.wakeSet,
    description:
      'Sets a wake rule on a connected Google account, so a matching mail wakes this ' +
      'conversation or a task, and returns the rule ID. Gmail mail is silent until a rule ' +
      'matches it. Use it when you are waiting for a mail, such as a booking confirmation. ' +
      'A mail matches when it fits every field you give, and with none it matches every ' +
      'mail. A match wakes its target at once, unless the rule woke it within its window, ' +
      'and then it arrives with the later ones in one wake. A rule never matches mail that ' +
      'came before it ran, so look for that with gmail.search. It waits for ' +
      "{{ owner.name }}'s review unless an allow rule covers it.",
    input: {
      type: 'object',
      properties: {
        from: {
          type: 'array',
          items: { type: 'string', pattern: addressPattern },
          minItems: 1,
          description:
            'Senders to match, as addresses or as @domain for every address of one domain, ' +
            'such as ["sam@example.org", "@airline.example"]. Leave it out for any sender.',
        },
        subject: {
          type: 'string',
          minLength: 1,
          description:
            'Text the subject must hold, in any case, such as "booking". Leave it out for any ' +
            'subject.',
        },
        thread: {
          type: 'string',
          description:
            'A thread ID to match, as gmail.search or gmail.read shows it. Leave it out for ' +
            'any thread.',
        },
        wake: {
          type: 'string',
          description:
            'What to wake: conversation, or the ID of a task that has not ended, such as ' +
            't6m2k9p4xa. Leave it out to wake whatever made the call.',
        },
        expires: {
          type: 'string',
          pattern: durationPattern,
          description:
            'How long the rule lasts, from 1m, such as 30m or 7d. Leave it out for a rule ' +
            'that lasts until you cancel it.',
        },
        window: {
          type: 'string',
          pattern: durationPattern,
          description:
            'The least time between 2 wakes, from 1m and no longer than expires, such as ' +
            '15m. Leave it out for the length the deployment sets.',
        },
        connection: connectionInput,
      },
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        rule: { type: 'string' },
        expiresAt: { type: ['string', 'null'] },
        window: { type: 'string' },
        replaced: { type: 'boolean' },
      },
      additionalProperties: false,
    },
    declaration: gmailDeclarations.wakeSet,
    execution: 'queued',
    resolveInput: makeResolveGmailWakeInput(deps),
    run: () =>
      Promise.resolve({ status: 'error', message: `${gmailToolNames.wakeSet} runs only queued` }),
  };
}
