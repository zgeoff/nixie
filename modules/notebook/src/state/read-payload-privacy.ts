import type { Projection } from '@heynixie/kernel';
import { noteContentSchema } from '../notes/notebook-notes.ts';
import type { NotebookTables } from '../types.ts';

type ProjectedEvent = Parameters<Projection<NotebookTables>['apply']>[1];

// Whether a written or edited version was private, from its sealed content. A version is a fact
// the log already accepted, so content that fails the schema is a bug.
export function readPayloadPrivacy(event: ProjectedEvent): boolean {
  const parsed = noteContentSchema.safeParse(event.data['body']);

  if (!parsed.success) {
    throw new Error(`notebook version ${event.eventID} holds no note content`);
  }

  return parsed.data.isPrivate;
}
