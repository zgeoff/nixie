import type { ModelWords } from '@heynixie/agent';
import { field } from '@heynixie/kernel';
import type { NotebookOptions } from '@heynixie/notebook';
import { z } from 'zod';

const SUBJECT_SCHEMA = z.toJSONSchema(field.subject());

// The ID that a model reads for a record, from the same words that a tool's result goes through, so
// the notebook compares an ID with exactly what the assistant saw. A forgotten record keeps its ID
// there.
export function makeReadShortID(
  words: Pick<ModelWords, 'resolveOutput'>,
): NotebookOptions['readShortID'] {
  return async (wired, subject) => {
    const shown = await words.resolveOutput(SUBJECT_SCHEMA, subject, { wired, threadID: null });

    return typeof shown.value === 'string' ? shown.value : null;
  };
}
