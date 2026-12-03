import type { ToolDefinition } from '@heynixie/tools/definition';
import { formatDurationText, readWakeRules } from '@heynixie/triggers/wake';
import { phoneDeclarations } from '../connector/phone-declarations';
import { phoneToolNames } from '../connector/phone-tool-names';
import { phoneSourceID } from '../source/phone-source-id';
import type { PhoneContext } from '../types';

// phone.wake_list: every live rule of the assistant's own phone, whoever set it.
export function buildPhoneWakeListTool(context: PhoneContext): ToolDefinition {
  return {
    name: phoneToolNames.wakeList,
    description:
      'Lists every wake rule of your own phone that has not ended, whoever set it, each with ' +
      'its ID, what it matches, what it wakes, when it expires and its window. Use it to see ' +
      'why texts wake you, or before you set a rule that may exist. To end a rule, pass its ' +
      'ID to phone.wake_cancel.',
    input: { type: 'object', properties: {}, additionalProperties: false },
    output: {
      type: 'object',
      properties: { rules: { type: 'array', items: { type: 'object' } } },
      required: ['rules'],
      additionalProperties: false,
    },
    declaration: phoneDeclarations.wakeList,
    execution: 'direct',
    run: async () => {
      const rules = await readWakeRules(context.log.writer.db, {
        mailbox: { kind: 'source', sourceID: phoneSourceID },
        at: context.clock.now(),
      });

      return {
        status: 'ok',
        result: {
          rules: rules.map((rule) => ({
            rule: rule.shortID,
            match: {
              ...(rule.match.from === undefined ? {} : { from: [...rule.match.from] }),
              ...(rule.match.body === undefined ? {} : { body: rule.match.body }),
            },
            wake: rule.target.kind === 'conversation' ? 'conversation' : rule.target.taskID,
            expiresAt: rule.expiresAt === null ? null : new Date(rule.expiresAt).toISOString(),
            window: formatDurationText(rule.windowMs),
          })),
        },
      };
    },
  };
}
