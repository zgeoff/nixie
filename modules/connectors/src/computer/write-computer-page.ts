import type { JSONObject } from '@heynixie/log/records';
import type { DirectResult, ToolRun } from '@heynixie/tools/definition';
import type { ComputerReply } from '@heynixie/wire/computer';
import { getPageSession } from '../utils/get-page-session';
import { writeWebFetchPage } from '../web/write-web-fetch-page';
import type { ComputerToolOptions } from './computer-tool-options';
import { buildChallengeField } from './handover/build-challenge-field';
import { refuseComputer } from './run-computer-call';
import { pickText, redactComputerResult } from './with-secret-redaction';

type PageReply = Extract<ComputerReply, { kind: 'page' }>;

// Stores a tab's page as a part set the model can page through with web.fetch, and returns the
// first part. The stored copy carries a fetch URL that no URL parser accepts, so a later web.fetch
// of the same address never serves a page that a signed-in tab showed.
export async function writeComputerPage(
  options: ComputerToolOptions,
  run: ToolRun,
  tab: string,
  reply: PageReply,
): Promise<DirectResult> {
  const redacted = await redactComputerResult(options, {
    text: reply.page.text,
    url: reply.page.url,
    links: reply.page.links,
  });

  const stored = await writeWebFetchPage(
    options.log,
    {
      url: pickText(redacted['url']),
      fetchURL: 'computer tab',
      status: reply.page.status,
      contentType: null,
      isTruncated: false,
      blocked: 'computer_tab',
      text: pickText(redacted['text']),
      links: Array.isArray(redacted['links'])
        ? redacted['links'].filter((link) => typeof link === 'string')
        : [],
    },
    getPageSession(run),
    {
      textBytes: options.fetch.limits.textBytes,
      linkPathChars: options.fetch.linkPathChars,
      storeBytes: options.fetch.pageStoreBytes,
    },
  );

  if (stored === null) {
    return refuseComputer('SESSION_ENDED', 'the session ended before the page was stored');
  }

  const result: JSONObject = {
    tab,
    url: stored.url,
    status: stored.status,
    title: reply.page.title,
    page: stored.pageID,
    part: 1,
    parts: stored.parts.length,
    text: stored.parts[0] ?? '',
    isDiskNew: reply.isDiskNew,
    ...buildChallengeField(reply.hasChallenge),
    ...(reply.blocked === null ? {} : { blocked: reply.blocked }),
  };

  return { result };
}
