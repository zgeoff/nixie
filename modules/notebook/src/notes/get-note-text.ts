import { formatChecklist } from '../checklist/format-checklist.ts';
import type { NoteContent } from '../types.ts';

// The whole text of a version as Markdown, with every item of a checklist.
export function getNoteText(content: Pick<NoteContent, 'body' | 'checklist'>): string {
  return content.checklist === null
    ? (content.body ?? '')
    : formatChecklist(content.checklist, { includesChecked: true });
}
