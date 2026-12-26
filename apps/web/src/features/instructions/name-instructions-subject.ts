import type { SubjectRef } from '../../system/modules/types.ts';
import { formatPartName } from './format-part-name.ts';
import { formatPromptName } from './format-prompt-name.ts';

// A stored persona or prompt is named by an ID that says nothing, and one part of it by its names.
export function nameInstructionsSubject(subject: SubjectRef): Promise<string> {
  if (subject.id === 'persona') {
    return Promise.resolve('the persona');
  }

  const [prompt, part] = subject.id.split('/');

  if (prompt === undefined || part === undefined) {
    return Promise.resolve('the instructions');
  }

  return Promise.resolve(`the part “${formatPartName(part)}” of “${formatPromptName(prompt)}”`);
}
