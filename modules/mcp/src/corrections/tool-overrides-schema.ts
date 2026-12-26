import { z } from 'zod';

const argumentSchema = z.string().min(1);

const overrideSchema = z
  .strictObject({
    changes_data: z.boolean(),
    undoable: z.boolean().default(false),

    // The kind of place that each argument names, such as address.
    destinations: z.record(argumentSchema, z.string().min(1)).default({}),
    amount: argumentSchema.nullable().default(null),
    content: z.array(argumentSchema).nullable().default(null),
    repeat_key: argumentSchema.nullable().default(null),
    check: argumentSchema.nullable().default(null),
  })
  .superRefine((override, ctx) => {
    const key = override.repeat_key;

    if (key !== null && override.check !== null) {
      ctx.addIssue({ code: 'custom', message: 'it takes repeat_key or check, and not both' });
    }

    // nixie fills the key in after the rules and the user judged the call.
    const judged = [
      ...Object.keys(override.destinations),
      ...(override.content ?? []),
      ...(override.amount === null ? [] : [override.amount]),
    ];

    if (key !== null && judged.includes(key)) {
      ctx.addIssue({
        code: 'custom',
        path: ['repeat_key'],
        message: 'it names a recipient, the amount or content too',
      });
    }
  })
  .transform((override) => ({
    changesData: override.changes_data,
    isUndoable: !override.changes_data || override.undoable,
    destinations: override.destinations,
    amount: override.amount,
    content: override.content,
    repeatKey: override.repeat_key,
    check: override.check,
  }));

const toolName = z
  .string()
  .regex(/^[^.\s]+\.\S+$/u, 'name a tool by its server and its own name, such as garden.water');

// Your corrections to what tools say of themselves, by the full name of each, as the setting
// mcp_tool_overrides holds them.
export const toolOverridesSchema = z.record(toolName, overrideSchema);
