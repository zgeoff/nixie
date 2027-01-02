import type { ApplyTx, NoIntent, SubjectID } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { CALL_KINDS, CALL_SUBJECT_TYPE } from '../constants.ts';
import { toCallThreadID } from '../state/to-call-thread-id.ts';
import { writeSpeechChoice } from '../state/write-speech-choice.ts';
import type { CallParts, CallsScope, FoundParent } from '../types.ts';

interface NewCall {
  readonly startedBy: 'you' | 'nixie';
  readonly parent: FoundParent;
  readonly sessionID: string | null;
  readonly tabID: string | null;
  readonly rungBy: string | null;
  readonly ringEndsAtMs: number | null;
  readonly reason?: string;
}

interface OpenedCall {
  readonly callID: SubjectID<typeof CALL_SUBJECT_TYPE>;
  readonly threadID: string;
  readonly parentThreadID: string;
}

// Opens a call and its thread, with the model, the voice and the price of now.
export async function writeCallOpened(
  tx: ApplyTx<CallsScope, NoIntent>,
  parts: Pick<CallParts, 'options' | 'settings' | 'threads'>,
  call: NewCall,
): Promise<OpenedCall> {
  const settings = await parts.settings.read(tx);

  const values = settings.values;
  const subject = tx.newSubject(CALL_SUBJECT_TYPE);
  const threadID = toCallThreadID(subject.id);
  const parent = call.parent;

  const opened = {
    kind: CALL_KINDS.opened,
    subject,
    clear: {
      startedBy: call.startedBy,
      sessionID: call.sessionID,
      tabID: call.tabID,
      rungBy: call.rungBy,
      threadID,
      parentThreadID: parent.threadID,
      agentID: parent.agentID,
      agentInboxID: parent.agentInboxID,
      model: values.model,
      voice: values.voice,
      dollarsPerMinute: parts.options.speech.quote(values.dollarsPerMinute),
      ringEndsAtMs: call.ringEndsAtMs,
    },
  };

  const event =
    call.reason === undefined ? opened : { ...opened, payload: { reason: call.reason } };

  const account = await parts.options.speech.resolve(tx.wired, values);

  invariant(account !== null && 'open' in account, 'a call needs an approved account');

  await tx.append(event);

  await writeSpeechChoice(tx, subject.id, account);

  // The agent's inbox starts the call, so the call holds that inbox's limits, and a result that comes
  // after it ended climbs back there.
  await parts.threads.open(tx.wired, {
    id: threadID,
    cause: [subject, { type: parts.options.agentSubjectType, id: parent.agentID }],
    startedBy: parent.agentInboxID,
  });

  return { callID: subject.id, threadID, parentThreadID: parent.threadID };
}
