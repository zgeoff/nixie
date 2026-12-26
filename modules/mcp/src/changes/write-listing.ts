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
import type { toolsListed } from './tools-listed.ts';

type ToolMessages = Threads<{
  readonly 'tools-listed': typeof toolsListed;
  readonly 'tools-changed': typeof toolsChanged;
}>;

export interface ListingNews {
  readonly messages: Pick<ToolMessages, 'deliver' | 'readThreadsThatMay'>;

  // The thread where the user reads what changed.
  readonly threadID: string;

  // The tools that a listing gives the assistant.
  readonly pickOffer: PickOffer;
}

// Keeps a listing that says something new, and in the same commit tells the user what changed and each
// thread that may use a changed tool. Nobody wakes for it, and nobody hears of the first listing.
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
      copies: [],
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

  const changed = (changes?.changed ?? []).map((name) => `${server.name}.${name}`);

  const readers =
    changed.length === 0 ? [] : await news.messages.readThreadsThatMay(tx.wired, changed);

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
    copies: [],
  });

  // Otherwise the log would hold every listing for good, and each start would read them all.
  if (server.listingID !== null) {
    await tx.dropWords({ type: LISTING_SUBJECT_TYPE, id: server.listingID });
  }

  if (
    changes === null ||
    changes.added.length + changes.changed.length + changes.gone.length === 0
  ) {
    return;
  }

  const delivery = { key: listed.eventID, copies: [subject], wake: false } as const;

  await news.messages.deliver(tx.wired, news.threadID, 'tools-listed', {
    ...delivery,
    value: {
      server: server.name,
      added: toToolNames(changes.added),
      changed: toToolNames(changes.changed),
      gone: toToolNames(changes.gone),
    },
  });

  for (const threadID of readers) {
    await news.messages.deliver(tx.wired, threadID, 'tools-changed', {
      ...delivery,
      key: `${listed.eventID}:changed`,
      value: { server: server.name, changed: toToolNames(changes.changed) },
    });
  }
}
