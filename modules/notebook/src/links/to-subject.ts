import { field } from '@heynixie/kernel';
import type { SubjectRef } from '@heynixie/kernel';

export const subjectSchema = field.subject();

// A record from the notebook's own tables, typed as the subject an output names.
export function toSubject(subject: SubjectRef) {
  return subjectSchema.parse({ type: subject.type, id: subject.id });
}
