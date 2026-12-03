import { withWriteTransaction } from '@heynixie/log/records';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { endWakeRuleInTransaction, readWakeRules } from '@heynixie/triggers/wake';
import { z } from 'zod';
import { mailDeclarations } from '../connector/mail-declarations';
import { mailToolNames } from '../connector/mail-tool-names';
import { mailMailbox } from '../source/mail-wake-source';
import type { MailContext } from '../types';

const inputSchema = z.strictObject({ rule: z.string() });

// mail.wake_cancel: ends any live rule of the assistant's own mailbox. The matches that it held
// still arrive in a later wake.
export function buildMailWakeCancelTool(context: MailContext): ToolDefinition {
  return {
    name: mailToolNames.wakeCancel,
    description:
      'Ends a wake rule of your own mailbox, whoever set it, so no later mail matches it. Use ' +
      'it once you no longer wait on that mail, such as after a code has come. Mail that the ' +
      'rule already held still arrives in one later wake.',
    input: {
      type: 'object',
      properties: {
        rule: {
          type: 'string',
          description: 'The ID of the rule, as mail.wake_list shows it, such as w3m8k2p6qa.',
        },
      },
      required: ['rule'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: { rule: { type: 'string' }, ended: { type: 'boolean' } },
      required: ['rule', 'ended'],
      additionalProperties: false,
    },
    declaration: mailDeclarations.wakeCancel,
    execution: 'direct',
    run: async (call) => {
      const parsed = inputSchema.safeParse(call.input);

      if (!parsed.success) {
        return { status: 'error', message: z.prettifyError(parsed.error) };
      }

      const rules = await readWakeRules(context.log.writer.db, {
        mailbox: mailMailbox,
        at: context.clock.now(),
      });

      const rule = rules.find((entry) => entry.shortID === parsed.data.rule);

      if (rule === undefined) {
        return {
          status: 'error',
          message: `UNKNOWN_RULE: no live rule has the ID ${parsed.data.rule}`,
        };
      }

      await withWriteTransaction(context.log.writer, (tx) =>
        endWakeRuleInTransaction(tx, context, rule.ruleID, 'cancelled'),
      );

      return { status: 'ok', result: { rule: rule.shortID, ended: true } };
    },
  };
}
