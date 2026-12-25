import type { OutputOf } from '@heynixie/contract';
import type { MicrophoneStream } from '../../system/microphone/types.ts';
import type { StartTimer } from '../../system/utils/start-platform-timer.ts';
import type { CallLog } from './session/create-call-log.ts';

export type CallsRead = OutputOf<'calls.read'>;

export type RunningCall = NonNullable<CallsRead['call']>;

export type ListedCall = OutputOf<'calls.list'>['calls'][number];

export type CallEnd = NonNullable<ListedCall['endedBy']>;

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

  // The ring that this tab answered and has not connected yet.
  readonly answeredRing: string | null;

  // null until a call connects
  readonly log: CallLog | null;
}

// What a call takes from the browser beside its microphone.
export interface CallBrowser {
  readonly openAudio: OpenCallAudio;

  // Plays the tone until the returned function runs.
  readonly startTone: () => () => void;

  // Goes on while the browser is locked, as the call does.
  readonly startTimer: StartTimer;
}

export interface CallAudioHandlers {
  // The next 20 ms of the microphone.
  readonly onFrame: (frame: ArrayBuffer) => void;

  // What nixie has to hear of the playback: overlap, quiet or drained:<reply>.
  readonly onSignal: (signal: string) => void;

  // For the call log.
  readonly onEvent: (event: string, levels?: unknown) => void;

  // The browser stopped the sound.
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

export type OpenCallAudio = (
  stream: MicrophoneStream,
  handlers: CallAudioHandlers,
) => Promise<CallAudio>;
