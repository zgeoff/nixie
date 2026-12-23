import { scrubText } from '../scrub/scrub-text.ts';
import { toCaseInsensitiveForms } from '../scrub/to-case-insensitive-forms.ts';
import type { ValueForm } from '../scrub/types.ts';
import { scrubStream } from './scrub-stream.ts';

const EMPTY_STATUSES: ReadonlySet<number> = new Set([101, 204, 205, 304]);

// The reply without any of the forms, streamed as it arrives.
export function buildScrubbedReply(
  reply: Response,
  forms: readonly ValueForm[],
  method: string,
): Response {
  const nameForms = toCaseInsensitiveForms(forms);

  const headers = new Headers();

  for (const [name, entry] of reply.headers) {
    // A header name that holds the value can't carry the marker, so the header goes whole.
    const isDropped =
      name === 'content-encoding' ||
      name === 'content-length' ||
      scrubText(name, nameForms) !== name;

    if (!isDropped) {
      headers.append(name, scrubText(entry, forms));
    }
  }

  const init = { status: reply.status, statusText: scrubText(reply.statusText, forms), headers };

  if (reply.body === null || method === 'HEAD' || EMPTY_STATUSES.has(reply.status)) {
    return new Response(null, init);
  }

  return new Response(scrubStream(reply.body, forms), init);
}
