import { writeRecords } from '@heynixie/log/records';
import { callTurnTimedCodec } from '../record/call-turn-timed-codec';
import type { Call, CallsContext, SpeechEvent } from '../types';

type AnswerPlayed = Extract<SpeechEvent, { kind: 'answer_played' }>;

// Times the turn of an answered hand-off once the speech layer has played its answer. A hand-off
// this process never answered, as after a restart, has no wait to time, so it writes nothing.
export async function writeTurnTimed(
  context: CallsContext,
  call: Pick<Call, 'callID' | 'taskID'>,
  played: AnswerPlayed,
): Promise<void> {
  const handOff = context.runtime.handOffs.get(call.callID)?.get(played.handOffID);

  if (handOff === undefined || handOff.answeredAtMs === null) {
    return;
  }

  await writeRecords(context.log, [
    {
      kind: callTurnTimedCodec.kind,
      definitions: context.definitions(),
      thread: call.taskID,
      payload: callTurnTimedCodec.encode({
        callID: call.callID,
        handOffID: played.handOffID,
        firstAudioMs: played.firstAudioMs,
        handOffWaitMs: handOff.answeredAtMs - handOff.handedOffAtMs,
        cutOffByLayer: played.isCutOffByLayer,
        interruptedByYou: played.isInterruptedByYou,
      }),
    },
  ]);
}
