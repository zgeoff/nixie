import type { SubjectID, WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { CALL_KINDS, CALL_SUBJECT_TYPE } from '../constants.ts';
import { toCallThreadID } from '../state/to-call-thread-id.ts';
import type { CallParts, CallsScope } from '../types.ts';

interface NewCall {
  readonly startedBy: 'you' | 'nixie';
  readonly sessionID: string | null;
  readonly tabID: string | null;
  readonly rungBy: string | null;
  readonly ringEndsAtMs: number | null;
  readonly reason?: string;
}

interface OpenedCall {
  readonly callID: SubjectID<typeof CALL_SUBJECT_TYPE>;
  readonly threadID: string;
}

// Opens a call and its thread, with the model, the voice and the price of now.
export async function writeCallOpened(
  tx: WriteTx<CallsScope>,
  parts: Pick<CallParts, 'options' | 'settings' | 'threads'>,
  call: NewCall,
): Promise<OpenedCall> {
  const settings = await parts.settings.read(tx);

  const values = settings.values;

  invariant(values.dollarsPerMinute !== null, 'no call opens without a price');

  const subject = tx.newSubject(CALL_SUBJECT_TYPE);
  const threadID = toCallThreadID(subject.id);

  const opened = {
    kind: CALL_KINDS.opened,
    subject,
    clear: {
      startedBy: call.startedBy,
      sessionID: call.sessionID,
      tabID: call.tabID,
      rungBy: call.rungBy,
      threadID,
      model: values.model,
      voice: values.voice,
      dollarsPerMinute: values.dollarsPerMinute,
      ringEndsAtMs: call.ringEndsAtMs,
    },
  };

  const event =
    call.reason === undefined
      ? opened
      : { ...opened, payload: { reason: call.reason }, copies: [] };

  await tx.append(event);

  await parts.threads.open(tx.wired, {
    id: threadID,
    cause: [subject],
    startedBy: parts.options.conversationThreadID,
  });

  return { callID: subject.id, threadID };
}
