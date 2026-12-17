// The model loop's provider port, declared here as plain data so this adapter depends on no
// feature. The shapes match the loop's own, so a distribution passes one for the other.

export type JsonValue = null | boolean | number | string | readonly JsonValue[] | JsonObject;

export interface JsonObject {
  readonly [key: string]: JsonValue;
}

export type AnswerBlock =
  | { readonly type: 'text'; readonly text: string; readonly signature?: string }
  | {
      readonly type: 'reasoning';
      readonly text: string;
      readonly signature?: string;
      readonly isRedacted?: true;
    }
  | {
      readonly type: 'call';
      readonly id: string;
      readonly name: string;
      readonly input: JsonObject;
      readonly signature?: string;
    };

export interface AnswerMessage {
  readonly role: 'assistant';
  readonly content: readonly AnswerBlock[];
  readonly source: { readonly provider: string; readonly api: string; readonly model: string };
}

export type ProviderMessage =
  | { readonly role: 'user'; readonly text: string }
  | AnswerMessage
  | {
      readonly role: 'result';
      readonly callID: string;
      readonly name: string;
      readonly isError: boolean;
      readonly text: string;
    };

export interface ToolDeclaration {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonObject;
}

export interface ProviderRequest {
  readonly cacheKey: string;
  readonly system: string;
  readonly tools: readonly ToolDeclaration[];
  readonly messages: readonly ProviderMessage[];
}

export type Stop = 'end' | 'calls' | 'output_cap' | 'refusal';

export interface ProviderUsage {
  // the input tokens the provider read without its cache
  readonly inputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
  readonly outputTokens: number;
}

export type FailureKind =
  | 'overflow'
  | 'invalid_request'
  | 'auth'
  | 'billing'
  | 'quota'
  | 'account'
  | 'model_not_found'
  | 'rate_limit'
  | 'overloaded'
  | 'server_error'
  | 'unknown';

export type ProviderEvent =
  | { readonly kind: 'text-delta'; readonly text: string }
  | { readonly kind: 'reasoning-delta'; readonly text: string }
  | {
      readonly kind: 'answer';
      readonly message: AnswerMessage;
      readonly stop: Stop;
      readonly usage?: ProviderUsage;
    }
  | {
      readonly kind: 'failed';
      readonly error: FailureKind;
      readonly detail: string;
      readonly usage?: ProviderUsage;
    };

export interface ModelProvider {
  readonly stream: (request: ProviderRequest, signal: AbortSignal) => AsyncIterable<ProviderEvent>;
}

export type ProviderAPI = 'anthropic-messages' | 'openai-responses';

// What the credential file holds: an API key, or a plan login's token. A ChatGPT plan goes through
// the model gateway, which holds the login; the profile names the account the gateway signed in.
export type ProviderCredential =
  | { readonly kind: 'api_key' }
  | { readonly kind: 'claude_plan' }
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

export type SendRequest = (url: string, init: RequestInit) => Promise<Response>;

// A model API's error: the HTTP status when it answered with an error response, null when the
// stream failed after it began, and the error's code, or its type when it has no code.
export interface APIError {
  readonly status: number | null;
  readonly code: string | null;
  readonly message: string;
}
