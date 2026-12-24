import type { z } from 'zod';
import type { controlRoutes } from './control-routes.ts';
import type { ScriptedReply } from './types.ts';

// A mandate that allows memory.remember when the scripted condition holds.
export function buildMandateReplies(
  ruleCondition: NonNullable<z.output<typeof controlRoutes.addReply.input>['ruleCondition']>,
): ScriptedReply[] {
  return [
    {
      toolUse: {
        name: 'rules_propose_mandate',
        input: {
          title: ruleCondition.title,
          rules: [
            {
              ruling: 'allow',
              effects: ['memory.remember'],
              condition: ruleCondition.cel,
              note: ruleCondition.note,
            },
          ],
        },
      },
    },
  ];
}
