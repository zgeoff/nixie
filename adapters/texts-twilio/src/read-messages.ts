import { z } from 'zod';
import { messageSchema } from './message-schema.ts';
import type { Message } from './message-schema.ts';
import type { Outside } from './types.ts';

const pageSchema = z.object({
  messages: z.array(messageSchema),
  next_page_uri: z.string().nullable(),
});

interface MessagesQuery {
  // The list itself, such as https://api.twilio.com/2010-04-01/Accounts/AC…/Messages.json.
  readonly url: string;
  readonly search: URLSearchParams;

  // Whether no later page can hold a message that the caller wants.
  readonly isLast: (page: readonly Message[]) => boolean;
}

// The messages of a list, page by page.
export async function readMessages(out: Outside, query: MessagesQuery): Promise<Message[]> {
  const messages: Message[] = [];
  let url: string | null = `${query.url}?${query.search.toString()}`;

  while (url !== null) {
    const reply = await out.network.fetch(url, { signal: out.signal, secret: out.secret });

    if (reply.status !== 200) {
      throw new Error(`Twilio answered ${String(reply.status)} to a list of messages`);
    }

    const answer: unknown = await reply.json();

    const page = pageSchema.parse(answer);

    messages.push(...page.messages);

    url = query.isLast(page.messages) ? null : resolveNextURL(query.url, page.next_page_uri);
  }

  return messages;
}

// The next page of the same list. Twilio names it by a path, and any other place gets no key.
function resolveNextURL(listURL: string, next: string | null): string | null {
  if (next === null) {
    return null;
  }

  const list = new URL(listURL);
  const url = new URL(next, listURL);

  if (url.origin !== list.origin || url.pathname !== list.pathname) {
    throw new Error('Twilio named a next page that is not of the same list');
  }

  return url.href;
}
