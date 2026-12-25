import invariant from 'tiny-invariant';
import { z } from 'zod';
import { collectToolResults } from './collect-tool-results.ts';
import type { controlRoutes } from './control-routes.ts';
import type { ScriptedBody, ScriptedReply } from './types.ts';

type AddedReply = z.output<typeof controlRoutes.addReply.input>;

// A search of the web, then each fetch in order. A fetch of the last page names it by the ID that the
// fetch before it gave.
export function buildWebReplies(
  reply: Pick<AddedReply, 'webFetches' | 'webSearch'>,
): ScriptedReply[] {
  const search =
    reply.webSearch === undefined
      ? []
      : [{ toolUse: { name: 'web_search', input: reply.webSearch } }];

  const fetches = (reply.webFetches ?? []).map((asked) => ({
    toolUse: { name: 'web_fetch', input: buildFetchInput(asked) },
  }));

  return [...search, ...fetches];
}

type AskedFetch = NonNullable<AddedReply['webFetches']>[number];

function buildFetchInput(asked: AskedFetch) {
  const { lastPage, ...input } = asked;

  return lastPage === true
    ? (body: ScriptedBody) => ({ ...input, pageID: getLastPageID(body) })
    : input;
}

const fetchedSchema = z.looseObject({ pageID: z.string() });

function getLastPageID(body: ScriptedBody): string {
  const page = collectToolResults(body, 'web_fetch')
    .flatMap((result) => fetchedSchema.safeParse(result.value).data ?? [])
    .at(-1);

  invariant(page !== undefined, 'no fetch gave a page ID');

  return page.pageID;
}
