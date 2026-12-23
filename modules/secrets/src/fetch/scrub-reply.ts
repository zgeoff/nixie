import { buildValueForms } from '../scrub/build-value-forms.ts';
import { buildScrubbedReply } from './build-scrubbed-reply.ts';

// Cuts one secret out of the reply to a request that carried it, for a sender that places the secret
// itself.
export function scrubReply(reply: Response, secret: string, method: string): Response {
  return buildScrubbedReply(reply, buildValueForms(secret), method);
}
