import invariant from 'tiny-invariant';
import type { AddedContext, PromptOverride, PromptShape } from '../types.ts';
import { fillTemplate } from './fill-template.ts';

// Each part fills in turn, so a part reads only the parts before it, and a value's own braces stay
// text.
export function renderPrompt(
  shape: PromptShape,
  context: AddedContext,
  override: PromptOverride | undefined,
): string {
  const given = { ...context.values, persona: context.persona.trim() };

  const values = new Map(shape.paths.map((path) => [path, getValue(given, path)]));

  for (const [name, part] of Object.entries(shape.parts)) {
    values.set(`parts.${name}`, fillTemplate(override?.parts[name] ?? part.text, values));
  }

  return fillTemplate(override?.template ?? shape.template, values).trimEnd();
}

function getValue(given: Readonly<Record<string, string>>, path: string): string {
  const value = given[path];

  invariant(value !== undefined, `the prompt was given no value for its path "${path}"`);

  return value;
}
