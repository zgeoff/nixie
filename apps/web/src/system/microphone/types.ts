export interface MicrophonePermission extends EventTarget {
  readonly state: PermissionState;
}

interface MicrophoneTrack {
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

// Some browsers let you ask for access but won't report the existing permission.
export type MicrophoneAccess =
  | 'checking'
  | 'unknown'
  | 'refused'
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
