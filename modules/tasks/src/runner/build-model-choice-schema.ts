import { choiceText } from '@heynixie/tools/definition';
import type { z } from 'zod';
import type { TaskStartBounds } from '../types';

// The schema of a `model` option whose choices are the selectable models, the same names and
// descriptions wherever a tool offers them. Null when no model is selectable, and the tool then
// leaves the option out.
export function buildModelChoiceSchema(
  models: TaskStartBounds['models'],
  lead: string,
): z.ZodString | null {
  if (models.length === 0) {
    return null;
  }

  const choices = models.map((entry) => `${entry.name}: ${entry.description}`).join('; ');

  return choiceText(models.map((entry) => entry.name)).describe(`${lead} ${choices}`);
}
