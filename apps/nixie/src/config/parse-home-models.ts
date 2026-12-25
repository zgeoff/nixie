import { z } from 'zod';
import { parseIPNetwork } from '../start/parse-ip-network.ts';

const homeModel = z.strictObject({
  id: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]*$/u)

    // The providers' keys sit in an object by these IDs, where this one finds what every object has.
    .refine((id) => id !== 'constructor'),
  name: z.string().trim().min(1),
  api: z.enum(['anthropic-messages', 'openai-responses']),
  base_url: z.string().min(1),
  model: z.string().trim().min(1),
  context_window: z.int().positive(),
  within: z
    .string()
    .refine((value) => parseIPNetwork(value) !== null)
    .exactOptional(),
  key_path: z.string().min(1).exactOptional(),
  sees_pictures: z.boolean().default(false),
});

const homeModels = z
  .array(homeModel)
  .refine((models) => new Set(models.map((model) => model.id)).size === models.length, {
    path: ['id'],
  });

// One model server of the user's own, as the settings write it.
export type HomeModelEntry = z.infer<typeof homeModel>;

type ParsedHomeModels =
  | { readonly kind: 'read'; readonly models: readonly HomeModelEntry[] }
  | { readonly kind: 'invalid'; readonly issue: string };

// Reads the list of model servers, written as JSON. A refusal names the entry and its key, and never
// repeats a value, since a misplaced key could sit in one.
export function parseHomeModels(text: string): ParsedHomeModels {
  let value: unknown;

  try {
    value = JSON.parse(text);
  } catch {
    return { kind: 'invalid', issue: 'must be a list of model servers, written as JSON' };
  }

  const parsed = homeModels.safeParse(value);

  return parsed.success
    ? { kind: 'read', models: parsed.data }
    : { kind: 'invalid', issue: formatIssue(parsed.error.issues[0]?.path ?? []) };
}

const EXPECTED: ReadonlyMap<unknown, string> = new Map([
  ['id', 'is a lowercase word of its own for each server, such as attic'],
  ['name', 'is what you call the server, such as Attic server'],
  ['api', 'is anthropic-messages or openai-responses'],
  ['base_url', 'is the address of its API'],
  ['model', "is the server's own ID for the model"],
  ['context_window', 'is how many tokens the model holds, such as 128000'],
  ['within', 'is one network, such as 192.168.1.20/32'],
  ['key_path', 'is the file that holds its key'],
  ['sees_pictures', 'is true or false'],
]);

function formatIssue(path: readonly PropertyKey[]): string {
  const index = path.find((part) => typeof part === 'number');
  const field = path.find((part) => EXPECTED.has(part));
  const which = index === undefined ? '' : `, in entry ${String(index + 1)}`;
  const expected = EXPECTED.get(field);

  return expected === undefined
    ? `must be a list whose entries hold only id, name, api, base_url, model, context_window, within, key_path and sees_pictures${which}`
    : `has a wrong ${String(field)}${which}: it ${expected}`;
}
