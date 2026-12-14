import { createContext } from 'react';
import { createRelayPeer } from './create-relay-peer';

export interface CallTrack {
  enabled: boolean;
  readonly stop: () => void;
}

export interface CallMicrophone {
  readonly getTracks: () => readonly CallTrack[];
}

export interface CallPeer {
  readonly setMuted?: (muted: boolean) => void;
  readonly readConnectionState: () => RTCPeerConnectionState;
  readonly addTrack: (track: CallTrack, stream: CallMicrophone) => void;
  readonly prepare: () => Promise<void>;
  readonly connect: (ticket: string) => Promise<void>;
  readonly onConnectionState: (listener: (state: RTCPeerConnectionState) => void) => void;
  readonly close: () => void;
}

// What a call takes from the browser: the microphone, and a peer connection to the speech layer.
export interface CallEnvironment {
  // asks for the microphone with the browser's echo cancellation on
  readonly openMicrophone: () => Promise<CallMicrophone>;
  readonly createRelayPeer: (
    onRetry: (retry: boolean) => void,
    record: (event: string, measurement?: unknown) => void,
  ) => CallPeer;
}

const browserCallEnvironment: CallEnvironment = {
  openMicrophone: () =>
    globalThis.navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false },
    }),
  createRelayPeer,
};

export const CallEnvironmentContext = createContext<CallEnvironment>(browserCallEnvironment);
