import { vaultGroupNameSchema } from '@heynixie/contract';
import { isBlockHeld, ruleExceptFieldsSchema, ruleObjectSchema } from '@heynixie/policy/rules';
import { z } from 'zod';

const vaultGroupNamesSchema = z
  .array(vaultGroupNameSchema)
  .min(1)
  .optional()
  .describe(
    'The names of vault groups, such as household, so the rule matches only a call on an ' +
      'entry that sits in one of them. Each name must be a group the vault holds. ' +
      'rule.list shows each group by its short ID. Leave it out to match any entry.',
  );

const mandateExceptBlockSchema = ruleExceptFieldsSchema
  .extend({ vaultGroups: vaultGroupNamesSchema })
  .refine((block) => isBlockHeld(block), {
    message: 'an except block needs at least one field, or it would skip every call',
  })
  .meta({ minProperties: 1 })
  .describe("Calls the rule leaves to ask, in the rule's own match fields.");

const mandateRuleSchema = ruleObjectSchema
  .omit({
    outcome: true,
    mandate: true,
    expires: true,
    vaultGroups: true,
    except: true,
    lift: true,
  })
  .extend({
    outcome: z
      .literal('allow')
      .describe('Always allow, because a mandate only lets calls through.'),
    vaultGroups: vaultGroupNamesSchema,
    except: z
      .array(mandateExceptBlockSchema)
      .min(1)
      .optional()
      .describe(
        'Blocks of calls the rule leaves out, such as [{"tools": ["mail.send"]}]. A block ' +
          'leaves out a call it catches in part. Leave it out to leave none out.',
      ),
  });

export const mandateInputSchema = z.strictObject({
  title: z
    .string()
    .min(1)
    .max(120)
    .describe(
      'A label for the card, up to 120 characters, such as "Calendar invites today". It is never ' +
        'part of a rule.',
    ),
  rules: z
    .array(mandateRuleSchema)
    .min(1)
    .max(10)
    .describe(
      'From 1 to 10 allow rules. A rule matches a call when every field it gives matches, such ' +
        'as {"outcome": "allow", "tools": ["calendar.create_event"]}.',
    ),
  expires: z.iso
    .datetime({ offset: true })
    .optional()
    .describe(
      'When the mandate ends, as an ISO 8601 date and time with an offset, such as ' +
        '2026-12-03T18:00:00+00:00. Leave it out to end it at the next midnight, which is ' +
        'refused when it falls past the longest mandate allowed.',
    ),
});

export type MandateInput = z.output<typeof mandateInputSchema>;
