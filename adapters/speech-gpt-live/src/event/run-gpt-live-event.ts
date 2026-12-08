import { match } from 'ts-pattern';
import { quietMs } from '../constants';
import { endGPTLiveSession } from '../session/end-gpt-live-session';
import { raiseSpeechEvent } from '../session/raise-speech-event';
import { sendGPTLiveEvent } from '../session/send-gpt-live-event';
import { startQuietTimer } from '../session/start-quiet-timer';
import type { GPTLiveOptions, GPTLiveSession, SpokenLine } from '../types';
import { findSpeakingLine } from './find-speaking-line';
import { flushHeardSlices } from './flush-heard-slices';
import { flushTalkSlices } from './flush-talk-slices';
import type { GPTLiveEvent } from './gpt-live-event-schema';
import { joinSlices } from './join-slices';
import { raiseAnswersPlayed } from './raise-answers-played';
import { raiseLastSpeech } from './raise-last-speech';
import { scheduleSessionEnding } from './schedule-session-ending';
import { startCut } from './start-cut';

// Takes one event of the sideband into the session: speech becomes `heard`, hand-offs and `spoke`,
// talk over an answer becomes a cut, and an answer gone quiet becomes `answer_played`. Every other
// event is ignored.
export function runGPTLiveEvent(
  options: GPTLiveOptions,
  session: GPTLiveSession,
  event: GPTLiveEvent,
): void {
  if (event.event_id !== undefined) {
    // each attach opens with a replay of the events that came before it
    if (session.seenEventIDs.has(event.event_id)) {
      return;
    }

    session.seenEventIDs.add(event.event_id);
  }

  match(event)
    .with({ type: 'session.started' }, (started) => {
      scheduleSessionEnding(options, session, started.session?.expires_at);
    })
    .with({ type: 'session.input_transcript.delta' }, (input) => {
      runInputSlice(options, session, {
        text: input.delta,
        startMs: input.start_ms,
        endMs: input.end_ms,
      });
    })
    .with({ type: 'session.output_transcript.delta' }, (output) => {
      runOutputSlice(options, session, {
        text: output.delta,
        startMs: output.start_ms,
        endMs: output.end_ms,
      });
    })
    .with({ type: 'session.delegation.created' }, (created) => {
      runDelegation(session, created.delegation.id, created.offset_ms);
    })
    .with({ type: 'session.commentary.appended' }, (appended) => {
      runAppended(options, session, appended.client_event_id, appended.start_ms);
    })
    .with({ type: 'session.closed' }, () => {
      raiseLastSpeech(session);

      if (!session.isClosing) {
        raiseSpeechEvent(session, { kind: 'dropped' });
      }

      endGPTLiveSession(session);
    })
    .with({ type: 'error' }, (failure) => {
      runProviderError(options, session, failure.error);
    })
    .exhaustive();
}

interface Slice {
  readonly text: string;
  readonly startMs: number;
  readonly endMs: number;
}

function runInputSlice(options: GPTLiveOptions, session: GPTLiveSession, slice: Slice): void {
  session.requestSlices.push(slice);
  session.heardSlices.push(slice);

  startCut(options, session, slice.startMs);

  startQuietTimer(options.clock, session.inputQuiet, quietMs, () => {
    flushHeardSlices(session, Number.POSITIVE_INFINITY);
  });
}

function runOutputSlice(options: GPTLiveOptions, session: GPTLiveSession, slice: Slice): void {
  session.lastOutputAtMs = options.clock.now();

  // a line that a cut waits on still takes the speech that reaches the session late, even when the
  // quiet timer has ended the line meanwhile
  const line = findSpeakingLine(session.lines, slice.startMs);

  if (line === undefined) {
    session.talkSlices.push(slice);
  } else {
    line.firstSpokenAtMs ??= session.lastOutputAtMs;

    line.spoken.push(slice);

    // the speech layer has moved past an earlier line that never got its first words
    endWordlessLines(session, slice.startMs);
  }

  startOutputQuietTimer(options, session);
}

// Ends each line that started before `beforeMs` on the session's timeline with no words yet.
function endWordlessLines(session: GPTLiveSession, beforeMs: number): void {
  for (const line of session.lines) {
    if (isAwaitingFirstWords(line) && line.startMs !== null && line.startMs < beforeMs) {
      line.isPlaying = false;
    }
  }
}

// A line the user cut never waits for words: the speech layer stops it.
function isAwaitingFirstWords(line: SpokenLine): boolean {
  return (
    line.isPlaying && !line.isCutting && line.startMs !== null && line.firstSpokenAtMs === null
  );
}

// A line is over once the speech layer has said nothing for a while, unless it waits on its cut or
// on its first words: those can arrive much later, and must stay the line's own, never small talk.
function startOutputQuietTimer(options: GPTLiveOptions, session: GPTLiveSession): void {
  startQuietTimer(options.clock, session.outputQuiet, quietMs, () => {
    for (const line of session.lines) {
      if (!(line.isCutting && !line.isCut) && !isAwaitingFirstWords(line)) {
        line.isPlaying = false;
      }
    }

    raiseAnswersPlayed(session);
    flushTalkSlices(session);
  });
}

function runDelegation(session: GPTLiveSession, delegationID: string, offsetMs: number): void {
  flushTalkSlices(session);
  flushHeardSlices(session, offsetMs);

  // the user asked for something new, so a line from before it with no words yet never gets them
  endWordlessLines(session, offsetMs);
  raiseAnswersPlayed(session);

  const request = joinSlices(session.requestSlices.filter((slice) => slice.startMs <= offsetMs));

  session.requestSlices = session.requestSlices.filter((slice) => slice.startMs > offsetMs);

  // An empty thinking part, sent at once, keeps the speech layer silent while nixie's turn runs: it
  // makes up no result and promises nothing, as the empty commentary part does.
  sendGPTLiveEvent(session, {
    type: 'session.thinking.append',
    event_id: `thinking_${String(session.nextEventNumber)}`,
    delegation_id: delegationID,
    content: '',
  });

  session.nextEventNumber += 1;

  raiseSpeechEvent(session, { kind: 'hand_off', handOffID: delegationID, request });
}

function runAppended(
  options: GPTLiveOptions,
  session: GPTLiveSession,
  clientEventID: string | undefined,
  startMs: number,
): void {
  if (clientEventID !== undefined) {
    session.pendingEventIDs.delete(clientEventID);
  }

  const line = session.lines.find((candidate) => isLineEvent(candidate, clientEventID));

  if (line === undefined) {
    return;
  }

  line.startMs ??= startMs;
  line.appendedAtMs ??= options.clock.now();

  // each part starts the line playing again, after a gap between the parts
  line.isPlaying = true;

  startOutputQuietTimer(options, session);
}

function isLineEvent(line: SpokenLine, clientEventID: string | null | undefined): boolean {
  return (
    clientEventID !== undefined &&
    clientEventID !== null &&
    (clientEventID === line.eventID || clientEventID.startsWith(`${line.eventID}.`))
  );
}

interface ProviderError {
  readonly type?: string | undefined;
  readonly message?: string | undefined;
  readonly param?: string | null | undefined;
  readonly client_event_id?: string | null | undefined;
}

function runProviderError(
  options: GPTLiveOptions,
  session: GPTLiveSession,
  error: ProviderError,
): void {
  const clientEventID = error.client_event_id ?? undefined;
  const line = session.lines.find((candidate) => isLineEvent(candidate, clientEventID));

  // a commentary that the provider refused is never spoken, and a close no longer waits on it
  if (clientEventID !== undefined) {
    session.pendingEventIDs.delete(clientEventID);
  }

  if (line !== undefined && line.startMs === null) {
    session.lines = session.lines.filter((candidate) => candidate !== line);
  }

  // the refused part may have been the last one an answer that went quiet waited on
  raiseAnswersPlayed(session);

  options.logEvent(
    'calls.speech_provider_error',
    {
      sessionID: session.sessionID,
      type: error.type ?? null,
      param: error.param ?? null,
      message: error.message ?? null,
    },
    'warn',
  );
}
