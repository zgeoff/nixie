import type { SubjectRef } from '@heynixie/kernel';
import type { ThreadMessage } from '../../types.ts';

// The files whose names the messages still hold. A message that lost its words holds none.
export function collectNamedFiles(messages: readonly ThreadMessage[]): readonly SubjectRef[] {
  return messages.flatMap((message) => (message.text === null ? [] : (message.namedFiles ?? [])));
}
