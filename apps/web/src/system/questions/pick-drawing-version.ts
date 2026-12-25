import type { Question } from './types.ts';

// Which drawing of its action a question holds, or null when nixie could not draw it.
export function pickDrawingVersion(question: Question): string | null {
  return question.description.kind === 'drawn' ? question.description.version : null;
}
