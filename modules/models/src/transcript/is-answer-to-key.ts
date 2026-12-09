import type { InputMessage } from '@heynixie/wire/loop';

// A result answers the call its key names only when its own call index agrees with the key, so a
// record where the two differ leaves the call open.
export function isAnswerToKey(callKey: string, messages: readonly InputMessage[]): boolean {
  return messages.every(
    (message) => message.role === 'result' && callKey.endsWith(`:${message.call}`),
  );
}
