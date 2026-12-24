import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { jsonObjectSchema } from '../schema/json-object-schema.ts';
import { buildListedTools } from '../tools/build-listed-tools.ts';
import type { ListedTool, ServerLine } from '../types.ts';
import { sendRequest } from './send-request.ts';

const MAX_PAGES = 20;
const MAX_LISTING_BYTES = 1024 * 1024;

const pageSchema = z.object({
  // A server that asks for more first hasn't listed its tools yet.
  resultType: z.literal('complete').optional(),
  tools: z.array(jsonObjectSchema),
  nextCursor: z.string().optional(),
});

// Every tool that a server lists and nixie can offer. It throws on a listing past its limits. No
// error repeats the server's words, because the person who runs nixie reads it.
export async function listTools(
  line: ServerLine,
  signal: AbortSignal,
): Promise<readonly ListedTool[]> {
  const tools: JsonObject[] = [];
  let bytes = 0;
  let cursor: string | undefined;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const answer = await sendRequest(line, {
      method: 'tools/list',
      params: cursor === undefined ? {} : { cursor },
      maxBytes: MAX_LISTING_BYTES,
      signal,
    });

    if (answer.kind === 'error') {
      throw new Error('the server answered the listing with an error');
    }

    const parsed = pageSchema.safeParse(answer.result);

    if (!parsed.success) {
      throw new Error("the server sent a listing that nixie can't read");
    }

    bytes += new Blob([JSON.stringify(parsed.data.tools)]).size;

    if (bytes > MAX_LISTING_BYTES) {
      throw new Error('the server lists more than 1 MiB of tools');
    }

    tools.push(...parsed.data.tools);

    cursor = parsed.data.nextCursor;

    if (cursor === undefined) {
      return buildListedTools(tools);
    }
  }

  throw new Error(`the server lists its tools on more than ${MAX_PAGES} pages`);
}
