// The provider shapes are agent's, so the loop and this adapter share one copy. The adapter keeps
// only what a profile, the broker and the guest's API parsing need.
export type {
  AnswerBlock,
  AnswerMessage,
  FailureKind,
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

  // endpoint: the one host behind OpenRouter that may answer, with no other to fall back on.
  | { readonly kind: 'openrouter_key'; readonly endpoint?: string }
  | { readonly kind: 'chatgpt_plan'; readonly accountID: string; readonly planType: string };

export type Effort = 'low' | 'medium' | 'high' | 'xhigh';

export interface ProviderProfile {
  readonly api: ProviderAPI;
  readonly model: string;
  readonly baseURL: string;
  readonly credential: ProviderCredential;
  readonly effort: Effort;

  // short keeps the provider's prompt cache for minutes, long for an hour
  readonly cacheLifetime: 'short' | 'long';

  // the most output tokens of one answer; the provider package's own limit for the model when unset
  readonly maxTokens?: number;
}

// Dollars per million tokens. A profile writes every cache entry at its one cache lifetime, so a
// cache write takes cacheWrite on a short lifetime and cacheWrite1h on a long one.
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

// A model that a provider offers, as models.json holds it.
export interface ListedModel {
  readonly id: string;
  readonly name: string;
  readonly contextWindow: number;

  // Those it takes, the usual one first.
  readonly efforts: readonly Effort[];

  // null: the provider gives no fixed price, so nothing on it is priced.
  readonly rates: ModelPrices | null;
}

export type { MemoryKillRead } from '@heynixie/sandbox';

export type SendRequest = (url: string, init: RequestInit) => Promise<Response>;

// A model API's error: the HTTP status when it answered with an error response, null when the
// stream failed after it began, and the error's code, or its type when it has no code.
export interface APIError {
  readonly status: number | null;
  readonly code: string | null;
  readonly message: string;
}
