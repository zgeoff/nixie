import { findThreadInbox } from '@heynixie/agent';
import type { ResolveNoticeThread, ThreadInbox } from '@heynixie/agent';
import type {
  LateNotice,
  Outbox,
  OutboxReceipt,
  UntypedCapability,
  WiredTx,
} from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { resolveToolOutcome } from '../tools/resolve-tool-outcome.ts';
import type { ToolSurfaceOptions } from '../tools/types.ts';
import { pickLateNoticeText } from './pick-late-notice-text.ts';

export interface NoticeOutboxOptions {
  readonly inboxes: readonly ThreadInbox[];

  // Asked in order; the first thread one names takes the notice.
  readonly resolvers: readonly ResolveNoticeThread[];

  // The capabilities that between them reach every operation whose late result a thread can hear,
  // such as the conversation's and a task's own.
  readonly capabilities: readonly UntypedCapability[];
  readonly surface: ToolSurfaceOptions;

  // The owner's configured name, or null when none is set.
  readonly ownerName: string | null;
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

    const picked = pickLateNoticeText(notice.operation, notice.result.kind, options.ownerName);

    if (picked.kind === 'wait') {
      return picked;
    }

    const text =
      picked.kind === 'text' ? picked.text : await resolveLateResult(options, tx, notice);

    const received = await inbox.deliver(tx, threadID, {
      key: `notice:${notice.actionID}:${notice.result.kind}`,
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
): Promise<string> {
  const listing = options.capabilities
    .flatMap((capability) => capability.list())
    .find((candidate) => candidate.operation === notice.operation);

  invariant(
    listing !== undefined,
    `a late notice names ${notice.operation}, which no tool reaches`,
  );

  const shortIDs = options.surface.shortIDs;

  const outcome = await resolveToolOutcome(listing, notice.result, {
    ...options.surface,
    shortIDs: {
      readShortID: (subject) => shortIDs.readShortID(subject, tx),
      resolve: (shortID) => shortIDs.resolve(shortID, tx),
    },
  });

  const call = `Your call to ${notice.operation} settled`;

  return outcome.isPrivate
    ? `${call}. Its result is private, so this message leaves it out.`
    : `${call}:\n${outcome.text}`;
}
