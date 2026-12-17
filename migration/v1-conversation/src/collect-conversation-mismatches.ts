import type { Mismatch } from '@heynixie/v1-import/extension';
import type { ConversationPlan } from './types.ts';

// What the staged log holds for one planned message.
export interface StagedMessage {
  readonly forgotten: boolean;
  readonly text: string | null;
  readonly sender: string | null;
  readonly hasShortID: boolean;
  readonly copiedFrom: readonly string[];
  readonly contextID: string | null;
}

export interface StagedConversation {
  readonly messages: ReadonlyMap<string, StagedMessage>;
  readonly contextCopies: readonly string[];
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

    const expected = {
      forgotten: message.content.kind === 'erased',
      text: message.content.kind === 'present' ? message.content.text : null,
      sender: message.sender,
      hasShortID: true,
      copiedFrom: [...message.copiedFrom].toSorted(),
      contextID: plan.contextID,
    };

    const actual = { ...found, copiedFrom: [...found.copiedFrom].toSorted() };

    return JSON.stringify(actual) === JSON.stringify(expected)
      ? []
      : [{ what, detail: 'reads back other than the v1 record it was imported from' }];
  });

  const expectedContext = [...plan.sessionEventIDs].toSorted();
  const actualContext = [...staged.contextCopies].toSorted();

  if (JSON.stringify(expectedContext) !== JSON.stringify(actualContext)) {
    mismatches.push({
      what: `conversation context ${plan.contextID ?? 'none'}`,
      detail: `links ${String(actualContext.length)} session records where v1 held ${String(expectedContext.length)}`,
    });
  }

  return mismatches;
}
