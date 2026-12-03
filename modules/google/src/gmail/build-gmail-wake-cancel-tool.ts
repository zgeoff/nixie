import { withWriteTransaction } from '@heynixie/log/records';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { findToolPins } from '@heynixie/tools/names';
import { endWakeRuleInTransaction, readWakeRules } from '@heynixie/triggers/wake';
import { z } from 'zod';
import { readPinnedContexts } from '../call/read-pinned-contexts';
import { buildGmailMailbox } from './build-gmail-mailbox';
import { gmailDeclarations } from './gmail-declarations';
import { gmailToolNames } from './gmail-tool-names';
import type { GmailDeps } from './types';

const inputSchema = z.strictObject({ rule: z.string() });

// gmail.wake_cancel: ends a live rule of any account the run may use. It takes the connection from the
// rule, and refuses UNKNOWN_RULE for a rule of another mailbox. A cancel only narrows what wakes the
// assistant, so it never asks. The matches that the rule held still arrive in a later wake.
export function buildGmailWakeCancelTool(deps: GmailDeps): ToolDefinition {
  return {
    name: gmailToolNames.wakeCancel,
    description:
      'Cancels a wake rule of a connected Google account, whoever set it, so no later mail ' +
      'matches it. Use it when you no longer need to hear about that mail, such as a thread ' +
      'that is settled. Mail the rule already held still arrives in one later wake. It ' +
      "needs no one's review, because it only narrows what wakes you.",
    input: {
      type: 'object',
      properties: {
        rule: {
          type: 'string',
          description: 'The ID of the rule, as gmail.wake_list shows it, such as w3k8p2m6qa.',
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
    declaration: gmailDeclarations.wakeCancel,
    execution: 'direct',
    run: async (call, tool) => {
      const parsed = inputSchema.safeParse(call.input);

      if (!parsed.success) {
        return { status: 'error', message: z.prettifyError(parsed.error) };
      }

      const live = await readPinnedContexts(
        deps.access,
        findToolPins(tool.run.connectionPins, call.tool),
      );

      for (const context of live) {
        const rules = await readWakeRules(deps.log.writer.db, {
          mailbox: buildGmailMailbox(context.connectionID),
          at: deps.clock.now(),
        });

        const rule = rules.find((entry) => entry.shortID === parsed.data.rule);

        if (rule !== undefined) {
          await withWriteTransaction(deps.log.writer, (tx) =>
            endWakeRuleInTransaction(tx, deps.wake.context(), rule.ruleID, 'cancelled'),
          );

          return { status: 'ok', result: { rule: rule.shortID, ended: true } };
        }
      }

      return {
        status: 'error',
        message: `UNKNOWN_RULE: no live rule of a Google account has the ID ${parsed.data.rule}`,
      };
    },
  };
}
