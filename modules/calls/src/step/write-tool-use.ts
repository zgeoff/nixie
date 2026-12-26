import type { ToolOutcome } from '@heynixie/agent';
import type { EventID, ReadTx, SubjectRef, WriteTx } from '@heynixie/kernel';
import { CALL_SUBJECT_TYPE, TOOL_USED } from '../constants.ts';
import type { CallsScope } from '../types.ts';

export interface ToolUsed {
  readonly toolUseID: string;

  // What the speech model is to read.
  readonly text: string;

  // null when nothing ran, or nobody knows what ran.
  readonly outcome: Pick<ToolOutcome, 'kind' | 'sources' | 'actionID'> | null;

  // What a refusal names, since its words name no source.
  readonly named: readonly SubjectRef[];

  // The last forget before the use began.
  readonly forgetSeq: number;
}

export type KeptUse =
  | { readonly kind: 'kept'; readonly eventID: EventID }

  // Something that the text copies went since the use began, so nobody may read it.
  | { readonly kind: 'forgotten' };

// Keeps what a tool of the call gave back. The event copies each source of the text and quotes the
// action, so a forget that takes either one takes the text too.
export async function writeToolUse(
  tx: WriteTx<CallsScope>,
  callID: string,
  used: ToolUsed,
): Promise<KeptUse> {
  const outcome = used.outcome;
  const sources = outcome === null || outcome.sources === 'untraced' ? [] : outcome.sources;

  const copies = [...sources, ...used.named].map((subject) => ({
    type: subject.type,
    id: subject.id,
  }));

  const action =
    outcome?.actionID === undefined ? [] : [{ type: 'kernel.action', id: outcome.actionID }];

  const isForgotten = await readIsForgotten(tx, used, [...copies, ...action]);

  const subject = { type: CALL_SUBJECT_TYPE, id: callID } as const;

  if (isForgotten) {
    await tx.append({
      kind: TOOL_USED,
      subject,
      clear: { toolUseID: used.toolUseID, kind: 'forgotten', copies: [] },
    });

    return { kind: 'forgotten' };
  }

  const kept = await tx.append({
    kind: TOOL_USED,
    subject,
    clear: {
      toolUseID: used.toolUseID,
      kind: outcome?.kind ?? 'unknown',

      // What a text that is drawn from this one copies too.
      copies: [...copies, ...action],
    },
    payload: { text: used.text },
    copies,
    references: [...copies, ...action].map((target) => ({ role: 'quotes', target })),
  });

  return { kind: 'kept', eventID: kept.eventID };
}

// A forget erases only what is kept already, so one that came while the tool ran is looked up here.
// With words that name no source, any such forget may have been of theirs.
async function readIsForgotten(
  tx: Pick<ReadTx<CallsScope>, 'readIsErased' | 'readLastForgetSeq'>,
  used: ToolUsed,
  subjects: readonly SubjectRef[],
): Promise<boolean> {
  const lastForgetSeq = await tx.readLastForgetSeq();

  if (lastForgetSeq <= used.forgetSeq) {
    return false;
  }

  if (used.outcome?.sources === 'untraced') {
    return true;
  }

  for (const subject of subjects) {
    const isErased = await tx.readIsErased(subject, used.forgetSeq);

    if (isErased) {
      return true;
    }
  }

  return false;
}
