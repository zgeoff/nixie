import { MAX_BRIEF_CHARACTERS, MAX_NAME_CHARACTERS } from '@heynixie/tasks';

export interface DefinitionText {
  readonly name: string;
  readonly brief: string;
}

// v1 set no length limit on a definition's name or brief. v2 trims each and limits its length, so
// the import reports a definition outside that range instead of changing it.
export function pickTextRangeIssue(text: DefinitionText): string | null {
  return (
    pickFieldIssue('name', text.name, MAX_NAME_CHARACTERS) ??
    pickFieldIssue('brief', text.brief, MAX_BRIEF_CHARACTERS)
  );
}

function pickFieldIssue(field: string, value: string, maxCharacters: number): string | null {
  const length = value.trim().length;

  if (length === 0) {
    return `its ${field} is empty, and a v2 task needs one`;
  }

  if (length > maxCharacters) {
    return `its ${field} is ${String(length)} characters, over the ${String(maxCharacters)} a v2 task takes`;
  }

  return null;
}
