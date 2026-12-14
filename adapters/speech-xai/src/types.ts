import type { AudioDevice, AudioLink, SpeechEvent } from '@heynixie/calls';

export interface SpeechSocket {
  readonly send: (text: string) => void;
  readonly close: () => void;
  readonly messages: AsyncIterable<string>;
}

export interface GrokSession {
  readonly ready: Promise<boolean>;
  readonly events: AsyncIterable<SpeechEvent>;
  readonly attach: (device: AudioDevice) => AudioLink | null;
  readonly say: (text: string) => void;
  readonly inform: (text: string) => void;
  readonly results: (
    responseID: string,
    results: readonly { id: string; text: string }[],
  ) => Promise<boolean>;
  readonly close: () => void;
}
