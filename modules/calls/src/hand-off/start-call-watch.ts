import { ignoreRejection } from '@zgeoff/std';
import type { Call, CallsContext, SpeechEvent, SpeechOrigin } from '../types';
import { runSpeechEvent } from './run-speech-event';

export function startCallWatch(context: CallsContext, call: Call, sessionID: string): void {
  const speech = context.speech;

  if (speech === null) {
    return;
  }

  const stopping = new AbortController();

  context.runtime.watches.set(call.callID, stopping);

  ignoreRejection(
    runWatch(context, call, speech.events(sessionID), {
      sessionID,
      signal: stopping.signal,
    }),
    'runWatch logs each event that fails, and the end of the events',
  );
}

async function runWatch(
  context: CallsContext,
  call: Call,
  events: AsyncIterable<SpeechEvent>,
  origin: SpeechOrigin,
): Promise<void> {
  try {
    for await (const event of events) {
      if (origin.signal.aborted && event.kind !== 'spoke') {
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
