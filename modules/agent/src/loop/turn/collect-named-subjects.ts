import type { SubjectRef } from '@heynixie/kernel';
import type { ThreadMessage } from '../../types.ts';

// What the messages still name beside their own words, such as a file. A message that lost its words names
// nothing.
export function collectNamedSubjects(messages: readonly ThreadMessage[]): readonly SubjectRef[] {
  return messages.flatMap((message) => (message.text === null ? [] : (message.named ?? [])));
}
