import type { Log } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { renderChecklist } from '../checklist/render-checklist';
import { checklistBody } from '../checklist/types';
import type { ChecklistItem } from '../checklist/types';

export interface NoteText {
  readonly title: string;
  readonly body: string;
  readonly checklist?: readonly ChecklistItem[];
  readonly tags: readonly string[];
}

// The title, body and tags that the record at this sequence holds, or null once the key is gone.
export async function readNoteText(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  sequence: number,
): Promise<NoteText | null> {
  const [entry] = await readRecords(log, {
    afterSequence: sequence - 1,
    beforeSequence: sequence + 1,
    limit: 1,
  });

  const erasable = entry?.record.erasable;

  if (erasable?.status !== 'readable') {
    return null;
  }

  const fields = erasable.fields;
  const title = fields['title'];
  const body = fields['body'];
  const tags = fields['tags'];

  if (typeof title !== 'string' || !Array.isArray(tags)) {
    return null;
  }

  const labels = tags.filter((tag) => typeof tag === 'string');

  if (typeof body === 'string') {
    return { title, body, tags: labels };
  }

  const checklist = checklistBody.safeParse(body);

  return checklist.success
    ? {
        title,
        tags: labels,
        body: renderChecklist(checklist.data, true),
        checklist: checklist.data,
      }
    : null;
}
