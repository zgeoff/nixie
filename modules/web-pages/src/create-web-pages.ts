import { files } from '@heynixie/files';
import { defineFeature } from '@heynixie/kernel';
import type { ActionOrigin, SealedSecret, WiredRead } from '@heynixie/kernel';
import { sandboxes } from '@heynixie/sandboxes';
import { secrets } from '@heynixie/secrets';
import { DEFAULT_WEB_SETTINGS, PAGE_SHORT_ID_PREFIX, WEB_KINDS } from './constants.ts';
import { buildFetchPage } from './fetch/build-fetch-page.ts';
import { createSitePauses } from './fetch/create-site-pauses.ts';
import { buildConnect } from './key/build-connect.ts';
import { buildDisconnect } from './key/build-disconnect.ts';
import { buildReadConnection } from './key/build-read-connection.ts';
import { readSearchKey } from './key/read-search-key.ts';
import { parseLinkNumber } from './links/parse-link-number.ts';
import { readLink } from './links/read-link.ts';
import { writeTaggedLinks } from './links/write-tagged-links.ts';
import { readPage } from './pages/read-page.ts';
import { writeTranscriptEnded } from './pages/write-transcript-ended.ts';
import { WEB_MIGRATIONS } from './schema/web-migrations.ts';
import { buildSearch } from './search/build-search.ts';
import { buildPagesProjection } from './state/build-pages-projection.ts';
import { LINKS_PROJECTION } from './state/links-projection.ts';
import type { LinkedSource, PageForProgram, WebOptions, WebTables } from './types.ts';

interface KeyTx {
  readonly wired: WiredRead;
}

// Search and pages of the web. A page is read in a sandbox of its own, which reaches nothing, and is
// kept with the numbers of its links for as long as the transcript that fetched it.
export function createWebPages(options: WebOptions) {
  const settings = { ...DEFAULT_WEB_SETTINGS, ...options.settings };
  const pauses = createSitePauses(options.clock, settings);
  const reader = options.reader;

  const readers =
    reader === null
      ? null
      : sandboxes.disposable({
          name: 'page',
          image: reader.image,
          limits: reader.limits,
          network: 'none',
          slots: 1,
        });

  const kit = defineFeature<WebTables>()({
    name: 'web',
    subjects: {
      page: { shortIDPrefix: PAGE_SHORT_ID_PREFIX, forget: 'plain' },
      links: { shortIDPrefix: 'lnk', forget: 'plain' },
    },
    migrations: WEB_MIGRATIONS,
    uses: {
      files: files.use(),
      keys: secrets.use({ type: 'search-key' }),
      ...(readers === null ? {} : { readers }),
    },
  });

  const keys = kit.uses.keys;

  const readKey = async (tx: KeyTx): Promise<SealedSecret | null> => {
    const key = await readSearchKey(keys, tx);

    return key === null ? null : keys.seal(key.ref);
  };

  const fetchDeps = {
    ...options,
    settings,
    pauses,
    files: kit.uses.files,
    readers,
  };

  const feature = kit.feature({
    about: 'search the web and read its pages.',
    operations: {
      'web.fetch': kit.operation(buildFetchPage(fetchDeps)),
      'web.search': kit.operation(buildSearch({ ...options, readKey })),
      'web.connection': kit.operation(buildReadConnection(keys, options.search)),
      'web.connect': kit.operation(buildConnect(keys, options.search)),
      'web.disconnect': kit.operation(buildDisconnect(keys, options.search)),
    },
    projections: [kit.projection(buildPagesProjection()), kit.projection(LINKS_PROJECTION)],
  });

  return {
    feature,

    // Puts a link ID in place of each link of a text, for a feature that shows a text with links, such
    // as a mail. Null when the action comes from no conversation.
    tagLinks: kit.port(
      (tx, action: Pick<ActionOrigin, 'cause'>, read: LinkedSource) =>
        writeTaggedLinks({ readTranscript: options.readTranscript, settings }, tx, action, read),
      { recordsUse: [WEB_KINDS.linked] },
    ),

    readLinkAddress: kit.readPort(
      async (tx, action: Pick<ActionOrigin, 'cause'>, linkID: string) => {
        const number = parseLinkNumber(linkID);

        const transcript = await options.readTranscript(tx.wired, action);

        if (number === null || transcript === null) {
          return null;
        }

        const link = await readLink(tx, number);

        return link?.transcriptID === transcript.id ? link.url : null;
      },
    ),

    // For the distribution to call as a thread opens a new transcript, with the one that ended.
    endTranscript: kit.port((tx, transcriptID: string) => writeTranscriptEnded(tx, transcriptID)),

    // The text of a stored page, all its parts, for a program. Null when it is unknown, removed or from
    // another transcript.
    readPageText: kit.readPort(
      async (
        tx,
        action: Pick<ActionOrigin, 'cause'>,
        pageID: string,
      ): Promise<PageForProgram | null> => {
        const transcript = await options.readTranscript(tx.wired, action);
        const read = await readPage(tx, pageID, transcript?.id ?? null);

        return read.kind === 'page' ? { text: read.page.parts.join('') } : null;
      },
    ),
  };
}
