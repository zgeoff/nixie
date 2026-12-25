import { toolOverridesSchema } from '@heynixie/mcp';
import type { z } from 'zod';

type ParsedOverrides =
  | { readonly kind: 'parsed'; readonly overrides: z.output<typeof toolOverridesSchema> }
  | { readonly kind: 'invalid'; readonly message: string };

const FORM = 'must map each tool, such as garden.water, to what you correct of it, as JSON';

// Your corrections of tools, from the mapping that the setting holds as JSON. The message names the place
// that is wrong and never repeats a value.
export function parseToolOverrides(text: string): ParsedOverrides {
  const parsed = toolOverridesSchema.safeParse(parseJSON(text));

  if (parsed.success) {
    return { kind: 'parsed', overrides: parsed.data };
  }

  const [issue] = parsed.error.issues;
  const place = issue?.path.map(String).join('.') ?? '';

  return {
    kind: 'invalid',
    message: issue === undefined || place === '' ? FORM : `${FORM}: at ${place}, ${issue.message}`,
  };
}

// Text that is no JSON reads as nothing, which is no mapping either.
function parseJSON(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
