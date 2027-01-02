import type { FeatureNetwork, SealedSecret } from '@heynixie/kernel';
import type { Sites } from '@heynixie/secrets';

// These match the provider port of the feature that draws, which an adapter can't import.
export type ImageSize = '1024x1024' | '1536x1024' | '1024x1536';

export interface DrawRequest {
  readonly format?:
    | {
        readonly aspectRatio: string;
        readonly resolution?: string | undefined;
        readonly canvas: boolean;
      }
    | undefined;
  readonly model: string;
  readonly prompt: string;
  readonly size: ImageSize;

  // The PNG of the picture to edit, or null for a new one.
  readonly source: Uint8Array<ArrayBuffer> | null;
  readonly references: readonly Uint8Array<ArrayBuffer>[];
}

interface DrawContext {
  readonly network: FeatureNetwork;
  readonly secret: SealedSecret;
  readonly noteKeyRefused?: () => Promise<void>;
  readonly signal: AbortSignal;
}

export type DrawReply =
  | { readonly kind: 'image'; readonly bytes: Uint8Array; readonly reportedDollars?: number }
  | {
      readonly kind: 'rate-limited';
      readonly retryAfterMs: number | null;
      readonly message: string;
    }
  | {
      readonly kind: 'refused' | 'failed';
      readonly message: string;
      readonly isBilled: boolean;
      readonly reportedDollars?: number;
    };

export interface ImageProvider {
  readonly id: string;
  readonly name: string;
  readonly host: string;
  readonly keySites: Sites;
  readonly models: readonly unknown[];
  readonly listModels?: (
    context: DrawContext,
  ) => Promise<readonly unknown[] | { readonly status: number }>;
  readonly takes: { readonly source: boolean; readonly references: boolean };

  // Makes one request, and throws what the network throws.
  readonly draw: (request: DrawRequest, context: DrawContext) => Promise<DrawReply>;
}
