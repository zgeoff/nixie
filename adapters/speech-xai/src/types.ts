import type { JsonObject, NetworkSocket } from '@heynixie/kernel';

export interface GrokTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonObject;
}

export interface GrokOpening {
  readonly model: string;
  readonly instructions: string;
  readonly voice: string;
  readonly tools: readonly GrokTool[];

  // Ends the opening, and the session after it.
  readonly signal: AbortSignal;
}

interface KeyedRequest<Secret> {
  readonly secret: Secret;
  readonly signal: AbortSignal;
}

// The network of the one who opens a session, and the user's key in a form that this never reads.
export interface GrokContext<Secret> {
  readonly fetch: (url: string, init: KeyedRequest<Secret>) => Promise<Response>;
  readonly connect: (url: string, init: KeyedRequest<Secret>) => Promise<NetworkSocket>;
  readonly secret: Secret;
}

export interface GrokRequest {
  readonly id: string;
  readonly name: string;
  readonly input: string;
}

export type GrokEvent =
  | { readonly kind: 'sound'; readonly bytes: Uint8Array }

  // For the browser's playback.
  | { readonly kind: 'signal'; readonly text: string }

  // The user began to speak.
  | { readonly kind: 'started' }
  | { readonly kind: 'heard'; readonly text: string }
  | { readonly kind: 'spoke'; readonly text: string; readonly isCutShort: boolean }
  | { readonly kind: 'asks'; readonly id: string; readonly requests: readonly GrokRequest[] }

  // The reply has played to its end, or it had no sound.
  | { readonly kind: 'quiet' };

export interface GrokSession extends AsyncDisposable {
  // Throws the reason when the session drops.
  readonly events: AsyncIterable<GrokEvent>;
  readonly hear: (sound: Uint8Array) => void;
  readonly noteBrowser: (signal: string) => void;
  readonly say: (text: string, how: 'aloud' | 'background') => void;
  readonly giveResults: (
    requestID: string,
    results: readonly { readonly id: string; readonly text: string }[],
  ) => Promise<void>;
}

export type GrokOpened =
  | { readonly kind: 'opened'; readonly session: GrokSession }
  | { readonly kind: 'key-refused' };
