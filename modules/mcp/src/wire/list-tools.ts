import { z } from 'zod';
import { ServerFaultError } from '../server-fault-error.ts';
import { buildListedTools } from '../tools/build-listed-tools.ts';
import type { Listing, ServerLine } from '../types.ts';
import { buildStatusReason } from './build-status-reason.ts';
import { isOlderServer } from './is-older-server.ts';
import { openSession } from './open-session.ts';
import { sendRequest } from './send-request.ts';
import type { Answer } from './send-request.ts';
import type { OlderSession } from './types.ts';

const MAX_PAGES = 20;
const MAX_LISTING_BYTES = 1024 * 1024;

// Every tool that a server lists, and the form of the protocol that it answered in. It asks in the
// current form first, and in the older one when the server knows no other. It throws on a listing past
// its limits. No error repeats the server's words, because the user reads them as nixie's own.
export async function listTools(
  line: ServerLine,
  serverName: string,
  signal: AbortSignal,
): Promise<Listing> {
  const tools: Readonly<Record<string, unknown>>[] = [];
  let bytes = 0;
  let cursor: string | undefined;
  let session: OlderSession | null = null;

  const sendPage = (index: number): Promise<Answer> =>
    sendRequest(line, {
      method: 'tools/list',
      params: cursor === undefined ? {} : { cursor },
      maxBytes: MAX_LISTING_BYTES,
      signal,
      session,
      index,
    });

  for (let page = 0; page < MAX_PAGES; page += 1) {
    let answer = await sendPage(page);

    if (page === 0 && isOlderServer(answer)) {
      session = await openSession(line, signal);
      answer = await sendPage(page);
    }

    const parsed = parsePage(answer, line.usesKey);

    bytes += new Blob([JSON.stringify(parsed.tools)]).size;

    if (bytes > MAX_LISTING_BYTES) {
      throw new ServerFaultError('the server lists more than 1 MiB of tools');
    }

    tools.push(...parsed.tools);

    cursor = parsed.nextCursor;

    if (cursor === undefined) {
      return {
        ...buildListedTools(serverName, tools),
        protocol: session === null ? 'current' : 'older',
      };
    }
  }

  throw new ServerFaultError(`the server lists its tools on more than ${MAX_PAGES} pages`);
}

// What a tool holds is read tool by tool, because one that is too deep to read costs only itself.
const toolSchema = z.record(z.string(), z.unknown());

const pageSchema = z.object({
  // A server that asks for more first hasn't listed its tools yet.
  resultType: z.literal('complete').optional(),
  tools: z.array(toolSchema),
  nextCursor: z.string().optional(),
});

function parsePage(answer: Answer, usesKey = false): z.output<typeof pageSchema> {
  if (answer.kind === 'status') {
    throw new ServerFaultError(buildStatusReason(answer.status, usesKey));
  }

  if (answer.kind === 'error') {
    throw new ServerFaultError('the server answered the listing with an error');
  }

  const parsed = pageSchema.safeParse(answer.result);

  if (!parsed.success) {
    throw new ServerFaultError("the server sent a listing that nixie can't read");
  }

  return parsed.data;
}
