import type { OutputOf } from '@heynixie/contract';
import type { MicrophoneStream } from '../../system/microphone/types.ts';
import type { CallLog } from './session/create-call-log.ts';

export type CallsRead = OutputOf<'calls.read'>;

export type RunningCall = NonNullable<CallsRead['call']>;

// How the call that the page asked for stands.
export type AskedCall = NonNullable<CallsRead['asked']>;

export type CallEnd = OutputOf<'calls.hang-up'>['endedBy'];

type CallPhase =
  | 'idle'
  | 'asking'
  | 'starting'
  | 'connecting'
  | 'live'
  | 'reconnecting'

  // you hung up, and nixie has not said yet that the call ended
  | 'ending'
  | 'ended'
  | 'refused';

// The call that this tab carries, or what became of the last one.
export interface CallSnapshot {
  readonly phase: CallPhase;
  readonly callID: string | null;
  readonly threadID: string | null;

  // the thread that the call belongs to
  readonly parentThreadID: string | null;
  readonly agentID: string | null;
  readonly isMuted: boolean;

  // The microphone's sound waits to go out.
  readonly isUnstable: boolean;

  // nixie missed what you said over it, so you say it again.
  readonly isMissed: boolean;
  readonly startedAtMs: number | null;
  readonly endedBy: CallEnd | null;

  // Why the call did not start, in a sentence.
  readonly refusal: string | null;
  readonly hasHangUpFailed: boolean;

  // null until a call connects
  readonly log: CallLog | null;
}

// What a call takes from the browser beside its microphone.
export interface CallBrowser {
  readonly openAudio: OpenCallAudio;

  // Plays the tone until the returned function runs.
  readonly startTone: () => () => void;
}

export interface CallAudioHandlers {
  // The next 20 ms of the microphone.
  readonly onFrame: (frame: ArrayBuffer) => void;

  // What nixie has to hear of the playback: overlap, quiet or drained:<reply>.
  readonly onSignal: (signal: string) => void;

  // For the call log.
  readonly onEvent: (event: string, levels?: unknown) => void;

  // The browser stopped the sound after it had opened.
  readonly onFailed: () => void;
}

// The sound of a call in this browser.
export interface CallAudio {
  readonly play: (sound: ArrayBuffer) => void;

  // What nixie says of the reply: ready, heard, response:<reply> or finished:<reply>.
  readonly signal: (signal: string) => void;

  // Forgets what waits to play, once the connection dropped.
  readonly reset: () => void;
  readonly setMuted: (isMuted: boolean) => void;
  readonly close: () => void;
}

// It rejects once the signal aborts before the sound is open, and the signal does nothing after.
type OpenCallAudio = (
  stream: MicrophoneStream,
  handlers: CallAudioHandlers,
  signal: AbortSignal,
) => Promise<CallAudio>;
