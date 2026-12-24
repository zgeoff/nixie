export interface MicrophonePermission extends EventTarget {
  readonly state: PermissionState;
}

interface MicrophoneTrack {
  // false sends silence, as a muted call does
  enabled: boolean;
  readonly stop: () => void;
}

export interface MicrophoneStream {
  readonly getTracks: () => readonly MicrophoneTrack[];
}

// What a page takes from the browser's microphone.
export interface Microphone {
  // false for a page that came without HTTPS
  readonly hasMediaDevices: () => boolean;

  // null in a browser that doesn't say
  readonly queryPermission: () => Promise<MicrophonePermission | null>;

  // Asks you when the browser has no answer yet, and rejects when it gives no microphone. The caller
  // stops each track, or the browser goes on showing that it records.
  readonly openMedia: (constraints: MediaStreamConstraints) => Promise<MicrophoneStream>;
}

// not-asked covers a browser that doesn't say. failed is a microphone that did not start, such as on a
// device with none.
export type MicrophoneAccess =
  | 'checking'
  | 'not-asked'
  | 'asking'
  | 'on'
  | 'blocked'
  | 'failed'
  | 'unavailable';

export type MicrophoneEvent =
  | { readonly kind: 'no-devices' }
  | { readonly kind: 'permission-read'; readonly state: PermissionState | null }
  | { readonly kind: 'permission-changed'; readonly state: PermissionState }
  | { readonly kind: 'requested' }
  | { readonly kind: 'granted' }
  | { readonly kind: 'refused'; readonly state: PermissionState | null }
  | { readonly kind: 'not-started' };
