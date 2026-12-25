import { SendRefusedError } from '@heynixie/kernel';
import type { RefusedReply } from './make-ask-google.ts';

// What a send ends with when Google refuses it, with Google's own codes.
export function toRefusedError(reply: RefusedReply): SendRefusedError {
  const codes = [String(reply.status), ...reply.reasons.slice(0, 3)].join(', ');

  return new SendRefusedError(`Google refused it (${codes}).`, { changed: reply.changed });
}
