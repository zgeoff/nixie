import { refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { toLoginFreeText } from '../address/to-login-free-text.ts';
import { NOTHING_REACHED, WEB_KINDS } from '../constants.ts';
import type { WebScope } from '../types.ts';
import { buildFetchImpact } from './build-fetch-impact.ts';
import { describeFetchRefusal } from './describe-fetch-refusal.ts';
import { fetchInput } from './fetch-input.ts';
import type { FetchInput } from './fetch-input.ts';
import { fetchIntent } from './fetch-intent.ts';
import type { FetchIntent } from './fetch-intent.ts';
import { fetchOutput } from './fetch-output.ts';
import type { FetchOutput } from './fetch-output.ts';
import { fetchRefusal } from './fetch-refusal.ts';
import type { FetchRefusal } from './fetch-refusal.ts';
import { pickPageView } from './pick-page-view.ts';
import { readAddressFault, readFetchFault } from './read-fetch-fault.ts';
import { readFetchTarget } from './read-fetch-target.ts';
import { readShownAddress } from './read-shown-address.ts';
import { readSitePage } from './read-site-page.ts';
import type { FetchDeps, FetchEnd } from './types.ts';
import { writeFetchEnd } from './write-fetch-end.ts';

// What an attempt gets beside the time limit of its fetch. The attempt's own limits end first, so this
// is for a sandbox that never opens.
const SANDBOX_LIMIT_MS = 165_000;

export function buildFetchPage(
  deps: FetchDeps,
): Operation<WebScope, FetchInput, FetchOutput, FetchRefusal, undefined, FetchIntent, FetchEnd> {
  return {
    description:
      'Fetches a public web page or file and returns the final URL, status code and content type. Use it to read a page that a search found or a URL that {{ owner.name }} gave you. In scripts, an image comes back with its ID in picture.fileID. For other downloads, such as PDFs, file holds the file ID. Pass a linkID such as L12 to follow one of the links in the text. Use the page ID to read another part of a long page or search it without fetching it again. Link and page IDs last for this session only. A GitHub file, an npm or PyPI package or a Wikipedia article comes back in its raw or JSON form, and url shows what was fetched. A page you fetched a few minutes earlier comes back as the stored copy, with isCached true. isTruncated means the response exceeded its size limit. Downloads over 25 MiB have no file ID. blocked says that bot protection answered in place of the page. It refuses a URL that holds a secret that nixie keeps, unless {{ owner.name }} typed that URL, and a site that a rule refuses.',
    input: fetchInput,
    content: [],
    output: fetchOutput,
    refusal: fetchRefusal,
    describeRefusal: describeFetchRefusal,
    recordsUse: [WEB_KINDS.linked, WEB_KINDS.fetched],
    check: (input, tx) => readFetchFault(deps, tx, input),
    impact: async (input, tx) => {
      const target = await readFetchTarget(deps, tx, input);

      return target.kind === 'address' ? buildFetchImpact(target) : NOTHING_REACHED;
    },
    describe: async (input, tx) => {
      const address = await readShownAddress(tx, input);

      return { sentence: `Read ${address}`, fields: [{ label: 'Address', value: address }] };
    },
    apply: async (tx, input) => {
      const target = await readFetchTarget(deps, tx, input);

      if (target.kind === 'refused') {
        return target;
      }

      if (target.kind === 'page') {
        return pickPageView(target.page, target.view, false);
      }

      // A key can be saved while the call waits for an approval, and what is sent holds no login to scan.
      const fault = await readAddressFault(deps, tx, target);

      if (fault !== undefined) {
        return fault;
      }

      if (target.recent !== null) {
        return pickPageView(target.recent, target.view, true);
      }

      if (deps.reader === null) {
        return refuse({
          kind: 'failed' as const,
          reason:
            'nixie has no sandbox here to read a page in, so another call gets the same answer',
        });
      }

      const asked = toLoginFreeText(target.asked);

      const typed =
        asked === target.asked
          ? {}
          : { wasTypedWithLogin: await deps.wasTyped(tx.wired, tx.action, target.asked) };

      return tx.send({
        asked,
        ...typed,
        addresses: [target.rewritten, target.given].flatMap((address) =>
          address === null ? [] : [{ ...address, origins: [...address.origins] }],
        ),
        view: target.view,
        cause: tx.action.cause.map((subject) => ({ type: subject.type, id: subject.id })),
        transcriptID: target.transcriptID,
        actionID: tx.action.id,
      });
    },
    send: {
      intent: fetchIntent,
      retry: { kind: 'repeatable' },
      waitMs: 30_000,
      timeLimitMs: deps.settings.timeLimitMs + SANDBOX_LIMIT_MS,
      lane: () => ({ name: 'pages', atOnce: 1 }),
      attempt: (intent, context) => readSitePage(deps, intent, context),
      record: (tx, intent, outcome) =>
        outcome.kind === 'done' && outcome.sent !== null
          ? writeFetchEnd(deps, tx, intent, outcome.sent)
          : Promise.resolve(),
    },
  };
}
