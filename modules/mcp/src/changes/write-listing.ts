import type { WriteTx } from '@heynixie/kernel';
import type { Threads } from '@heynixie/threads';
import { pick } from '@zgeoff/std';
import { LISTING_SUBJECT_TYPE, MCP_KINDS, SERVER_SUBJECT_TYPE } from '../constants.ts';
import { pickGone } from '../servers/pick-gone.ts';
import type { ConnectedServer, Listing, MCPScope, PickOffer } from '../types.ts';
import { collectToolChanges } from './collect-tool-changes.ts';
import { collectUnchanged } from './collect-unchanged.ts';
import { isSameListing } from './is-same-listing.ts';
import { toToolNames } from './to-tool-names.ts';
import type { toolsChanged } from './tools-changed.ts';

type ToolMessages = Threads<{ readonly 'tools-changed': typeof toolsChanged }>;

export interface ListingNews {
  readonly messages: Pick<ToolMessages, 'deliver' | 'readThreadsThatMay'>;

  // The tools that a listing gives the assistant.
  readonly pickOffer: PickOffer;
}

// Keeps a listing that says something new, and in the same commit tells each thread that may use a
// changed tool. Nobody wakes for it, and nobody hears of the first listing.
export async function writeListing(
  tx: WriteTx<MCPScope>,
  news: ListingNews,
  server: ConnectedServer,
  listing: Listing,
): Promise<void> {
  const subject = { type: SERVER_SUBJECT_TYPE, id: server.id } as const;

  if (server.isUnhealthy) {
    await tx.append({
      kind: MCP_KINDS.healthChanged,
      subject,
      payload: { isUnhealthy: false, reason: null },
    });
  }

  if (server.listing !== null && isSameListing(server.listing, listing)) {
    return;
  }

  // It answers from the tools as they stood before this commit.
  const changes =
    server.listing === null
      ? null
      : collectToolChanges(news.pickOffer(server), news.pickOffer({ ...server, listing }));

  const changed = changes?.changed ?? [];

  const readers =
    changed.length === 0
      ? []
      : await news.messages.readThreadsThatMay(
          tx.wired,
          changed.map((name) => `${server.name}.${name}`),
        );

  const listed = await tx.append({
    kind: MCP_KINDS.listed,
    subject: tx.newSubject(LISTING_SUBJECT_TYPE),
    payload: {
      serverID: server.id,
      tools: listing.tools.map((tool) => ({ ...tool })),
      leftOut: listing.leftOut.map((tool) => ({ ...tool })),
      protocol: listing.protocol,
      gone: [...pickGone(server, listing)],
      unchanged: collectUnchanged(server, listing).map((tool) => pick(tool, ['name', 'seq'])),
    },
  });

  // Otherwise the log would hold every listing for good, and each start would read them all.
  if (server.listingID !== null) {
    await tx.dropWords({ type: LISTING_SUBJECT_TYPE, id: server.listingID });
  }

  for (const threadID of readers) {
    await news.messages.deliver(tx.wired, threadID, 'tools-changed', {
      key: `${listed.eventID}:changed`,
      wake: false,
      value: { server: server.name, changed: toToolNames(changed) },
    });
  }
}
