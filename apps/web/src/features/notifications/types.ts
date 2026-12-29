import type { InputOf, OutputOf } from '@heynixie/contract';

export type NotificationsRead = OutputOf<'notifications.read'>;

// Where a browser gets its pushes, and the keys they are encrypted with.
export type PushRegistration = InputOf<'notifications.turn-on'>;

// What the browser holds of its own, before nixie is asked anything.
export type HeldPush =
  | { readonly kind: 'install' }
  | { readonly kind: 'blocked-app' }
  | { readonly kind: 'unsupported' }

  // The user blocked notices of this site.
  | { readonly kind: 'blocked' }
  | { readonly kind: 'off' }
  | {
      readonly kind: 'held';
      readonly registration: PushRegistration;

      // The public key it was made with, as nixie writes keys. null when the browser doesn't say.
      readonly publicKey: string | null;
    };

// The browser's own part of web push.
export interface BrowserPush {
  readonly readHeld: () => Promise<HeldPush>;

  // Asks for the permission, then registers with the browser's push service. null when the user gives
  // no permission.
  readonly register: (publicKey: string) => Promise<PushRegistration | null>;
  readonly unregister: () => Promise<void>;
}

export type BrowserState =
  | 'confirming'
  | 'unconfirmed'
  | 'blocked-app'
  | 'install'
  | 'unsupported'
  | 'blocked'
  | 'off'
  | 'on';
