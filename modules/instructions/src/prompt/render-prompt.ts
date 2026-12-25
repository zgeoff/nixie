import invariant from 'tiny-invariant';
import type { PromptEntry, PromptOverride } from '../types.ts';
import { fillTemplate } from './fill-template.ts';

// Each part fills in turn, so a part reads only the parts before it, and a value's own braces stay
// text. A hidden part renders nothing, its suffix included.
export function renderPrompt<Context>(
  entry: PromptEntry<Context>,
  context: Context,
  override: PromptOverride | undefined,
): string {
  const built = entry.buildValues(context);

  const values = new Map(entry.paths.map((path) => [path, getBuiltValue(built, path)]));

  for (const [name, part] of Object.entries(entry.parts)) {
    const isShown = part.isShown?.(context) ?? true;
    const text = isShown ? fillTemplate(override?.parts[name] ?? part.text, values) : '';
    const rendered = text === '' ? '' : text + (part.suffix ?? '');

    values.set(`parts.${name}`, rendered);
  }

  return fillTemplate(override?.template ?? entry.template, values).trimEnd();
}

function getBuiltValue(built: Readonly<Record<string, string>>, path: string): string {
  const value = built[path];

  invariant(value !== undefined, `the prompt builds no value for its path "${path}"`);

  return value;
}
