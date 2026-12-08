import type { Call, CallsContext, HandOff, SpeechEvent, SpeechOrigin } from '../types';
import { runSpeechEvent } from './run-speech-event';

// Reads the call's speech session until it closes, one event at a time. The session's hand-offs
// become the call's current ones. Once the call ends or moves to a new session, the watch takes only
// what the speech layer still says and the answers it still plays while the session closes.
export function startCallWatch(context: CallsContext, call: Call, sessionID: string): void {
  const speech = context.speech;

  if (speech === null) {
    return;
  }

  const stopping = new AbortController();
  const handOffs = new Map<string, HandOff>();

  context.runtime.watches.set(call.callID, stopping);
  context.runtime.handOffs.set(call.callID, handOffs);

  void runWatch(context, call, speech.events(sessionID), {
    sessionID,
    signal: stopping.signal,
    handOffs,
  });
}

async function runWatch(
  context: CallsContext,
  call: Call,
  events: AsyncIterable<SpeechEvent>,
  origin: SpeechOrigin,
): Promise<void> {
  try {
    for await (const event of events) {
      if (origin.signal.aborted && !isClosingEvent(event)) {
        continue;
      }

      try {
        await runSpeechEvent(context, call, event, origin);
      } catch (error) {
        context.logEvent('calls.speech_event_failed', {
          callID: call.callID,
          kind: event.kind,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  } catch (error) {
    context.logEvent('calls.speech_watch_failed', {
      callID: call.callID,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

// What a closing session still records: the last words the speech layer says, and how an answer
// played. Anything else would start a turn or a reconnect for a session that is over.
function isClosingEvent(event: SpeechEvent): boolean {
  return event.kind === 'spoke' || event.kind === 'answer_played';
}
