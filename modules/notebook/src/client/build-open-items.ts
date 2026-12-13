import { renderChecklist } from '../checklist/render-checklist';
import type { NoteText } from '../note/read-note-text';

// The client shows this view first and uses the full body for history and "Show checked".
export function buildOpenItems(text: NoteText): { readonly openItems?: string } {
  if (text.checklist === undefined || !text.checklist.some((item) => item.checked)) {
    return {};
  }

  return { openItems: renderChecklist(text.checklist, false) };
}
