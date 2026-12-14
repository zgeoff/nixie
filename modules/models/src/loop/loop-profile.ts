import type { LoopTurnProfile } from '@heynixie/wire/loop';
import type { ModelProfile, ReasoningEffort } from '../types';

export interface LoopProfile extends ModelProfile {
  readonly api: LoopTurnProfile['api'];
  readonly effort: ReasoningEffort;

  // in tokens
  readonly contextWindow: number;

  // the most images, and image bytes, that one request carries
  readonly images: { readonly count: number; readonly bytes: number };
  readonly cacheTTL: '5m' | '1h';

  // true when the credential is a plan login: a Claude plan on anthropic-messages, and a ChatGPT
  // plan on openai-responses
  readonly planLogin: boolean;
  readonly providerPin?: string;
  readonly toolSearch: boolean;
}
