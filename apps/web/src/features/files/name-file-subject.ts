import type { ReadAct, SubjectRef } from '../../system/modules/types.ts';

// A file that a question or an activity row names, by its name. null once it is forgotten.
export async function nameFileSubject(subject: SubjectRef, read: ReadAct): Promise<string | null> {
  const listed = await read('files.list', { file: subject.id, limit: 1 });

  const name = listed.files[0]?.name ?? null;

  return name === null ? null : `the file “${name}”`;
}
