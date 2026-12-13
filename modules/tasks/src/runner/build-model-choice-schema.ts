import { choiceText } from '@heynixie/tools/definition';
import type { z } from 'zod';
import type { TaskStartBounds } from '../types';

export function buildModelChoiceSchema(models: TaskStartBounds['models']): z.ZodString | null {
  if (models.length === 0) {
    return null;
  }

  return choiceText(models.map((entry) => entry.name)).describe(
    'The model the task runs on. See model.list for descriptions. Leave it out for the usual one.',
  );
}
