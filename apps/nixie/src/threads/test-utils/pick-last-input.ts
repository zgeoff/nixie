import type { ModelRequest } from '@heynixie/agent';
import invariant from 'tiny-invariant';

export function pickLastInput(request: ModelRequest | undefined): string {
  const last = request?.messages.findLast((message) => message.role === 'user');

  invariant(last !== undefined, 'the model has read nothing');

  return last.text;
}
