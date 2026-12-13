import { readRecords } from '@heynixie/log/records';
import { writeFixedLine } from '../hand-off/write-fixed-line';
import type { Call, CallsContext, SpeechLayer } from '../types';

// nixie speaks first on a call it rang: the speech layer says the ring's reason as soon as the call
// connects, and the call's thread keeps the line, so the call's turns know why nixie rang. A
// reason that the user had nixie forget is not said.
export async function sayRingReason(
  context: CallsContext,
  speech: SpeechLayer,
  call: Pick<Call, 'callID' | 'taskID' | 'rangSequence'>,
  sessionID: string,
): Promise<void> {
  if (call.rangSequence === null) {
    return;
  }

  const [rang] = await readRecords(context.log, {
    afterSequence: 0,
    sequences: [call.rangSequence],
  });

  const reason =
    rang?.record.erasable.status === 'readable' ? rang.record.erasable.fields['reason'] : undefined;

  if (typeof reason !== 'string') {
    return;
  }

  try {
    await speech.say(sessionID, reason);
  } catch (error) {
    context.logEvent('calls.session_say_failed', {
      callID: call.callID,
      error: error instanceof Error ? error.message : String(error),
    });

    return;
  }

  if (!speech.attach) {
    await writeFixedLine(context, call, reason);
  }
}
