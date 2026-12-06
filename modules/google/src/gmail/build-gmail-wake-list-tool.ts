import type { JSONObject } from '@heynixie/log/records';
import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { formatDurationText, readWakeRules } from '@heynixie/triggers/wake';
import { z } from 'zod';
import { connectionInput } from '../call/connection-input';
import { forgottenOutcome } from '../call/forgotten-outcome';
import { buildGmailMailbox } from './build-gmail-mailbox';
import { gmailDeclarations } from './gmail-declarations';
import { gmailToolNames } from './gmail-tool-names';
import { makeResolveGmailInput } from './make-resolve-gmail-input';
import { readCallContext } from './read-call-context';
import type { GmailDeps } from './types';

const outputSchema = z.strictObject({ rules: z.array(z.looseObject({})) });

// gmail.wake_list: every live rule of one connection, whoever set it, with its target.
export function buildGmailWakeListTool(deps: GmailDeps): ToolDefinition {
  return defineTool({
    name: gmailToolNames.wakeList,
    description:
      'Lists the wake rules of one connected Google account that have not ended, each with ' +
      'its ID, what it matches, what it wakes, when it expires and its window. origin is ' +
      'tool for a rule gmail.wake_set made, and reply for one a send or a reply made. Use it ' +
      'to see why mail wakes you, or before you set a rule that may exist. To end a rule, ' +
      'pass its ID to gmail.wake_cancel.',
    input: z.strictObject({ connection: connectionInput.exactOptional() }),
    output: outputSchema,
    declaration: gmailDeclarations.wakeList,
    execution: 'direct',
    resolveInput: makeResolveGmailInput(deps.access),
    run: async (call) => {
      const context = await readCallContext(deps.access, call.input);

      if (context === null) {
        return forgottenOutcome;
      }

      const rules = await readWakeRules(deps.log.writer.db, {
        mailbox: buildGmailMailbox(context.connectionID),
        at: deps.clock.now(),
      });

      return {
        status: 'ok',
        result: {
          rules: rules.map((rule): JSONObject => ({
            rule: rule.shortID,
            match: {
              ...(rule.match.from === undefined ? {} : { from: [...rule.match.from] }),
              ...(rule.match.subject === undefined ? {} : { subject: rule.match.subject }),
              ...(rule.match.thread === undefined ? {} : { thread: rule.match.thread }),
            },
            wake: rule.target.kind === 'conversation' ? 'conversation' : rule.target.taskID,
            expiresAt: rule.expiresAt === null ? null : new Date(rule.expiresAt).toISOString(),
            window: formatDurationText(rule.windowMs),
            origin: rule.origin,
          })),
        },
      };
    },
  });
}
