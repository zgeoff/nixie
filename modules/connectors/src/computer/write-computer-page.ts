import type { JSONObject } from '@heynixie/log/records';
import type { DirectResult, ToolRun } from '@heynixie/tools/definition';
import type { ComputerReply } from '@heynixie/wire/computer';
import { getPageSession } from '../utils/get-page-session';
import { writeWebFetchPage } from '../web/write-web-fetch-page';
import type { ComputerToolOptions } from './computer-tool-options';
import type { ChallengeReason } from './finish-challenge';
import { buildChallengeField } from './handover/build-challenge-field';
import { refuseComputer } from './run-computer-call';

type PageReply = Extract<ComputerReply, { kind: 'page' }>;

// A page reply the tool result shows, with the reason its challenge, when it has one, went
// unsolved.
interface PageOutcome {
  readonly reply: PageReply;
  readonly challengeReason: ChallengeReason | undefined;
}

// Stores a tab's page as a part set the model can page through with web.fetch, and returns the
// first part. The stored copy carries a fetch URL that no URL parser accepts, so a later web.fetch
// of the same address never serves a page that a signed-in tab showed.
export async function writeComputerPage(
  options: ComputerToolOptions,
  run: ToolRun,
  tab: string,
  page: PageOutcome,
): Promise<DirectResult> {
  const reply = page.reply;

  const scrub = await readStoredScrubber(options);

  const stored = await writeWebFetchPage(
    options.log,
    {
      url: scrub(reply.page.url),
      fetchURL: 'computer tab',
      status: reply.page.status,
      contentType: null,
      isTruncated: false,
      blocked: 'computer_tab',
      text: scrub(reply.page.text),
      links: reply.page.links.map((link) => scrub(link)),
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
    ...buildChallengeField(reply.challenge, page.challengeReason),
    ...(reply.blocked === null ? {} : { blocked: reply.blocked }),
  };

  return { result };
}

// The stored copy keeps no vault secret at rest, so the scrub that a stored page gets is the one
// that the guard builds when it is bound
function readStoredScrubber(
  options: Pick<ComputerToolOptions, 'readGuard'>,
): Promise<(text: string) => string> {
  return options.readGuard === undefined
    ? Promise.resolve((text: string) => text)
    : options.readGuard().readScrubber();
}
