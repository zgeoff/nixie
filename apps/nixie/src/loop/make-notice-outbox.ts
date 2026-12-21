import { findThreadInbox, formatMessageTime } from '@heynixie/agent';
import type { ResolveNoticeThread, ThreadInbox } from '@heynixie/agent';
import { field } from '@heynixie/kernel';
import type {
  Clock,
  LateNotice,
  Listing,
  Outbox,
  OutboxReceipt,
  UntypedCapability,
  WiredTx,
} from '@heynixie/kernel';
import { z } from 'zod';
import { resolveToolOutcome } from '../tools/resolve-tool-outcome.ts';
import type { ToolSurfaceOptions } from '../tools/types.ts';
import { pickLateNoticeText } from './pick-late-notice-text.ts';

export interface NoticeOutboxOptions {
  readonly inboxes: readonly ThreadInbox[];

  // Asked in order; the first thread one names takes the notice.
  readonly resolvers: readonly ResolveNoticeThread[];

  // The operations whose late results read as the regular tools word them.
  readonly capability: UntypedCapability;
  readonly surface: ToolSurfaceOptions;

  // The owner's configured name, or null when none is set.
  readonly ownerName: string | null;

  // Says the year of a time only when it isn't this year, as a message's time reads.
  readonly clock: Clock;
}

// Delivers each late notice to the thread that started the action, as a message in that thread's
// inbox. A notice no thread should hear of counts as delivered; a thread no inbox owns, a receiver
// that waits, and an action that has not settled each leave the notice in the kernel's outbox.
export function makeNoticeOutbox(options: NoticeOutboxOptions): Outbox {
  return async (tx, notice) => {
    const threadID = await resolveNoticeThread(options.resolvers, tx, notice);

    if (threadID === null) {
      return { kind: 'delivered' };
    }

    const inbox = findThreadInbox(options.inboxes, threadID);

    if (inbox === null) {
      return { kind: 'wait', reason: `no inbox owns the thread ${threadID}` };
    }

    const picked = pickLateNoticeText(notice.operation, notice, {
      ownerName: options.ownerName,
      formatTime: (atMs) => formatMessageTime(atMs, options.surface.zone(), options.clock.now()),
    });

    if (picked.kind === 'wait') {
      return picked;
    }

    const text =
      picked.kind === 'text' ? picked.text : await resolveLateResult(options, tx, notice, threadID);

    // Put off, back again and put off once more are each news of the same question.
    const later = notice.later;
    const turn = later === undefined ? '' : `:${String(later.untilMs)}:${String(later.isBack)}`;

    const received = await inbox.deliver(tx, threadID, {
      key: `notice:${notice.actionID}:${notice.result.kind}${turn}`,
      text,
      source: { type: 'kernel.action', id: notice.actionID },
    });

    return received.kind === 'accepted'
      ? { kind: 'delivered' }
      : ({ kind: 'wait', reason: received.reason } satisfies OutboxReceipt);
  };
}

async function resolveNoticeThread(
  resolvers: readonly ResolveNoticeThread[],
  tx: WiredTx,
  notice: LateNotice,
): Promise<string | null> {
  for (const resolver of resolvers) {
    const threadID = await resolver(tx, notice);

    if (threadID !== null) {
      return threadID;
    }
  }

  return null;
}

// A send that ends after its call returned reads as the regular tools word its result, named by its
// operation. The outbox runs inside the kernel's write, so short IDs are read through its handle. A
// thread's messages reach the owner's view, so a private result is left out.
async function resolveLateResult(
  options: NoticeOutboxOptions,
  tx: WiredTx,
  notice: LateNotice,
  threadID: string,
): Promise<string> {
  const listing =
    options.capability.list().find((candidate) => candidate.operation === notice.operation) ??
    buildGoneListing(notice.operation);

  const shortIDs = options.surface.shortIDs;
  const readFile = options.surface.readFile;

  const outcome = await resolveToolOutcome(
    listing,
    notice.result,
    {
      ...options.surface,
      shortIDs: {
        readShortID: (subject) => shortIDs.readShortID(subject, tx),
        resolve: (shortID) => shortIDs.resolve(shortID, tx),
      },
      ...(readFile === undefined
        ? {}
        : { readFile: (fileThreadID, fileID) => readFile(fileThreadID, fileID, tx) }),
    },
    { threadID },
  );

  const call = `Your call to ${notice.operation} settled`;

  return outcome.isPrivate
    ? `${call}. Its result is private, so this message leaves it out.`
    : `${call}:\n${outcome.text}`;
}

// Nothing says any more what the result of an operation that has gone holds, so all of it reads as
// outside text.
function buildGoneListing(operation: string): Listing {
  const outside = z.toJSONSchema(field.outsideText());

  return {
    operation,
    toolName: operation,
    description: '',
    input: {},
    output: outside,
    refusal: outside,
    effects: [],
    content: null,
    keepsResult: true,
  };
}
