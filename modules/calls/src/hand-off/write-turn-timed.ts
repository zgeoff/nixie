import { writeRecords } from '@heynixie/log/records';
import { callTurnTimedCodec } from '../record/call-turn-timed-codec';
import type { Call, CallsContext, SpeechEvent, SpeechOrigin } from '../types';

type AnswerPlayed = Extract<SpeechEvent, { kind: 'answer_played' }>;

// Times an answered hand-off of the session that played it, even after the call ended or moved on.
// A hand-off this process never answered, as after a restart, has no wait to time, so it writes
// nothing.
export async function writeTurnTimed(
  context: CallsContext,
  call: Pick<Call, 'callID' | 'taskID'>,
  played: AnswerPlayed,
  origin: Pick<SpeechOrigin, 'handOffs'>,
): Promise<void> {
  const handOff = origin.handOffs.get(played.handOffID);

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
