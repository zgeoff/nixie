import type { ToolDefinition } from '@heynixie/tools/definition';
import { formatDurationText, readWakeRules } from '@heynixie/triggers/wake';
import { mailDeclarations } from '../connector/mail-declarations';
import { mailToolNames } from '../connector/mail-tool-names';
import { mailMailbox } from '../source/mail-wake-source';
import type { MailContext } from '../types';

// mail.wake_list: every live rule of the assistant's own mailbox, whoever set it.
export function buildMailWakeListTool(context: MailContext): ToolDefinition {
  return {
    name: mailToolNames.wakeList,
    description:
      'Lists every wake rule of your own mailbox that has not ended, each with its ID, what ' +
      'it matches, whom it wakes, when it expires, its window, and in origin whether ' +
      'mail.wake_set made it or a send did, to wake you on a reply. Use it before you set ' +
      'a rule that may already exist, or to find one to end with mail.wake_cancel.',
    input: { type: 'object', properties: {}, additionalProperties: false },
    output: {
      type: 'object',
      properties: { rules: { type: 'array', items: { type: 'object' } } },
      required: ['rules'],
      additionalProperties: false,
    },
    declaration: mailDeclarations.wakeList,
    execution: 'direct',
    run: async () => {
      const rules = await readWakeRules(context.log.writer.db, {
        mailbox: mailMailbox,
        at: context.clock.now(),
      });

      return {
        status: 'ok',
        result: {
          rules: rules.map((rule) => ({
            rule: rule.shortID,
            match: {
              ...(rule.match.from === undefined ? {} : { from: [...rule.match.from] }),
              ...(rule.match.subject === undefined ? {} : { subject: rule.match.subject }),
              ...(rule.match.thread === undefined ? {} : { thread: rule.match.thread }),
            },
            wake: rule.target.kind === 'conversation' ? 'conversation' : rule.target.taskID,
            expiresAt: rule.expiresAt === null ? null : new Date(rule.expiresAt).toISOString(),
            window: formatDurationText(rule.windowMs),
            origin: rule.origin === 'reply' ? 'reply' : 'tool',
          })),
        },
      };
    },
  };
}
