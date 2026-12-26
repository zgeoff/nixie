import { toolOverridesSchema } from '@heynixie/mcp';
import type { z } from 'zod';

type ParsedOverrides =
  | { readonly kind: 'parsed'; readonly overrides: z.output<typeof toolOverridesSchema> }
  | { readonly kind: 'invalid'; readonly message: string };

const FORM = 'must map each tool, such as garden.water, to what you correct of it';

// Your corrections of tools, from the mapping that the setting holds as JSON. The message names the place
// that is wrong and never repeats a value. It asks for JSON only when the text is none, because the
// mapping may come from the settings file, which you write as YAML.
export function parseToolOverrides(text: string): ParsedOverrides {
  const value = parseJSON(text);

  if (value === undefined) {
    return { kind: 'invalid', message: `${FORM}, as JSON` };
  }

  const parsed = toolOverridesSchema.safeParse(value);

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

// undefined for text that is no JSON.
function parseJSON(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
