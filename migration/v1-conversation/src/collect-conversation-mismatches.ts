import { isDeepStrictEqual } from 'node:util';
import type { PastedSpans } from '@heynixie/conversation/import';
import type { Mismatch } from '@heynixie/v1-import/extension';
import type { ConversationPlan, PlannedMessage, StagedFile } from './types.ts';

// What the staged log holds for one planned message.
export interface StagedMessage {
  readonly forgotten: boolean;
  readonly text: string | null;
  readonly pasted: PastedSpans;
  readonly from: PlannedMessage['from'];
  readonly hasShortID: boolean;
  readonly copiedFrom: readonly string[];
  readonly threadID: string | null;
  readonly isTaken: boolean;

  // Each file it names, or null for one that no event saved.
  readonly files: readonly (StagedFile | null)[];
}

export interface StagedConversation {
  readonly messages: ReadonlyMap<string, StagedMessage>;

  // The v1 session records the thread names, or null while no thread was opened.
  readonly sessionCopies: readonly string[] | null;

  // Why each event that the threads feature can't read is unreadable.
  readonly unreadable: readonly string[];
}

export function collectConversationMismatches(
  plan: ConversationPlan,
  staged: StagedConversation,
): Mismatch[] {
  const mismatches: Mismatch[] = plan.messages.flatMap((message) => {
    const what = `conversation message ${message.messageID}`;
    const found = staged.messages.get(message.messageID);

    if (found === undefined) {
      return [{ what, detail: 'missing from the staged store' }];
    }

    const content = message.content.kind === 'present' ? message.content : null;
    const copiedFrom = message.copiedFrom.toSorted();

    const expected = {
      forgotten: content === null,
      text: content?.text ?? null,
      pasted: content?.pasted ?? [],
      from: message.from,
      hasShortID: true,
      copiedFrom,
      threadID: plan.threadID,
      isTaken: true,
    };

    const { files, ...rest } = found;
    const actual = { ...rest, copiedFrom: found.copiedFrom.toSorted() };

    const expectedFiles = (content?.files ?? []).map((file) => ({
      name: file.name,
      mediaType: file.mediaType,
      threadIDs: [plan.threadID],
      messageIDs: [message.messageID],
      copiedFrom,
      holdsHistoryBytes: true,
    }));

    return [
      ...(isDeepStrictEqual(actual, expected)
        ? []
        : [{ what, detail: 'reads back other than the v1 record it was imported from' }]),
      ...(isDeepStrictEqual(files, expectedFiles)
        ? []
        : [{ what, detail: 'its files read back other than the attachments of its v1 record' }]),
    ];
  });

  for (const detail of staged.unreadable) {
    mismatches.push({ what: 'conversation event', detail });
  }

  const threadID = plan.threadID;

  if (threadID !== null && staged.sessionCopies === null) {
    mismatches.push({ what: `thread ${threadID}`, detail: 'missing from the staged store' });
  }

  const expectedCopies = [...plan.sessionEventIDs].toSorted();
  const actualCopies = [...(staged.sessionCopies ?? [])].toSorted();

  if (JSON.stringify(expectedCopies) !== JSON.stringify(actualCopies)) {
    mismatches.push({
      what: `thread ${threadID ?? 'none'}`,
      detail: `links ${String(actualCopies.length)} session records where v1 held ${String(expectedCopies.length)}`,
    });
  }

  return mismatches;
}
