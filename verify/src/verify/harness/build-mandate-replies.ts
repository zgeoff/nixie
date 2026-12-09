import type { z } from 'zod';
import type { controlRoutes } from './control-routes';

// A mandate that allows memory.remember when the scripted condition holds, with the scripted
// exceptions when there are any.
export function buildMandateReplies(
  ruleCondition: NonNullable<z.output<typeof controlRoutes.addReply.input>['ruleCondition']>,
) {
  return [
    {
      toolUse: {
        name: 'mcp__nixie__rule_propose_mandate',
        input: {
          title: ruleCondition.title,
          rules: [
            {
              outcome: 'allow',
              tools: ['memory.remember'],
              cel: ruleCondition.cel,
              note: ruleCondition.note,
              ...(ruleCondition.except === undefined ? {} : { except: ruleCondition.except }),
            },
          ],
        },
      },
    },
  ];
}
