export interface RetryConfig {
  readonly maxAttempts: number;
  readonly budgetMs: number;
  readonly detailChars: number;
}

// What the model learns from `connection_unavailable`: the status that stops the connection's
// tools and where the user reconnects it. A call that names a forgotten connection carries none.
export interface ConnectionUnavailable {
  readonly status?: 'needs_consent' | 'failing' | 'expiring' | 'disconnected';
  readonly reason?: 'unauthorised' | 'service_error' | 'no_answer';

  // when the status began
  readonly sinceMs?: number;

  // the path of the client page where the user reconnects the connection
  readonly reconnectPath: string;
}

// The one set of codes a connector's failed call reports. The first 3 come from the provider's
// answer, and the last 3 from nixie, because the provider never answered.
export type ConnectorErrorCode =
  | 'rate_limited'
  | 'failed'
  | 'refused'
  | 'no_answer'
  | 'fetch_refused'
  | 'connection_unavailable';

// What a connector tells the endpoint about a call that failed. `detail` is the provider's own
// message for a provider code, and nixie's reason for `fetch_refused`.
export interface ConnectorFailure {
  readonly code: ConnectorErrorCode;
  readonly status?: number;

  // when the provider names a time to try again
  readonly retryAfterMs?: number;
  readonly detail?: string;
  readonly unavailable?: ConnectionUnavailable;
}
