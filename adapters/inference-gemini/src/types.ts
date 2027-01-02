import type { Clock, FeatureNetwork, SealedSecret } from '@heynixie/kernel';
import type { z } from 'zod';
import type { UPLOADED_FILE } from './upload/uploaded-file.ts';

// A question about a recording from fromMs to toMs, where null is an end that it left out.
export interface Asked {
  readonly model: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly mediaType: string;
  readonly question: string;
  readonly fromMs: number | null;
  readonly toMs: number | null;
}

export interface ListenerContext {
  readonly noteRemovalFailed: () => void;
  readonly sealRemoval: (url: string) => SealedSecret;
  readonly fetch: FeatureNetwork['fetch'];
  readonly secret: SealedSecret;
  readonly noteKeyRefused?: () => Promise<void>;
  readonly signal: AbortSignal;
}

// What each request of one question goes through.
export interface GeminiLine extends ListenerContext {
  // The address of the API, with no slash at its end.
  readonly url: string;
  readonly clock: Clock;
}

// Where the model finds the sound: in the request, or in a file that was uploaded before.
export type SoundSource = { readonly data: string } | { readonly uri: string };

export type UploadedFile = z.infer<typeof UPLOADED_FILE>;
