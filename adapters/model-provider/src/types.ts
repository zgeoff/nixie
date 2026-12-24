import type { EFFORTS } from './constants.ts';

// The provider shapes are agent's, so the loop and this adapter share one copy. The adapter keeps
// only what a profile, the broker and the guest's API parsing need.
export type {
  AnswerBlock,
  AnswerMessage,
  FailureKind,
  ModelChoice,
  ModelEvent,
  ModelMessage,
  ModelPicture,
  ModelProvider,
  ModelRequest,
  ModelUsage,
  Stop,
  ToolSpec,
} from '@heynixie/agent';

export type JsonValue = null | boolean | number | string | readonly JsonValue[] | JsonObject;

export interface JsonObject {
  readonly [key: string]: JsonValue;
}

export type ProviderAPI = 'anthropic-messages' | 'openai-responses';

// What the credential file holds: an API key, or a plan login's token. A ChatGPT plan goes through
// the model gateway, which holds the login; the profile names the account the gateway signed in.
export type ProviderCredential =
  | { readonly kind: 'api_key' }
  | { readonly kind: 'claude_plan' }

  // upstream names the one provider behind OpenRouter that may answer
  | { readonly kind: 'openrouter_key'; readonly upstream?: string }
  | { readonly kind: 'chatgpt_plan'; readonly accountID: string; readonly planType: string };

export type Effort = (typeof EFFORTS)[number];

export interface ProviderProfile {
  readonly api: ProviderAPI;
  readonly model: string;
  readonly baseURL: string;
  readonly credential: ProviderCredential;
  readonly effort: Effort;

  // short keeps the provider's prompt cache for minutes, long for an hour
  readonly cacheLifetime: 'short' | 'long';

  // set for a model that the provider package doesn't list, such as one that runs at home
  readonly unlisted?: { readonly contextWindow: number };

  // the most output tokens of one answer; the provider package's own limit for the model when unset
  readonly maxTokens?: number;
}

// Dollars per million tokens. A cache write kept for an hour takes cacheWrite1h, and any other takes
// cacheWrite.
export interface PriceRates {
  readonly input: number;
  readonly cacheWrite: number;
  readonly cacheWrite1h: number;
  readonly cachedInput: number;
  readonly output: number;
}

// A provider that prices by prompt length charges the whole request at longPrompt's rates once the
// prompt passes overTokens.
export interface ModelPrices extends PriceRates {
  readonly longPrompt?: PriceRates & { readonly overTokens: number };
}

// How many pictures one request may hold, and the bytes of each request's pictures together.
export interface PictureLimits {
  readonly count: number;
  readonly bytes: number;
}

// One model as a provider lists it.
export interface ListedModel {
  readonly id: string;
  readonly name: string;
  readonly contextWindow: number;

  // the usual one first
  readonly efforts: readonly Effort[];
  readonly rates: ModelPrices | null;

  // null for a model that sees no picture
  readonly pictures?: PictureLimits | null;
  readonly canLoadTools?: boolean;
}

export type { MemoryKillRead } from '@heynixie/sandbox';

export type SendRequest = (url: string, init: BunFetchRequestInit) => Promise<Response>;

// A model API's error: the HTTP status when it answered with an error response, null when the
// stream failed after it began, and the error's code, or its type when it has no code.
export interface APIError {
  readonly status: number | null;
  readonly code: string | null;
  readonly message: string;

  // when the API said that it takes another request
  readonly retryAtMs?: number;
}
