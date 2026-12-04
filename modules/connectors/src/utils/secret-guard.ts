import type { JSONObject } from '@heynixie/log/records';

// What keeps a stored secret out of a model's reach. The composition root binds the feature that
// holds the secrets, and the computer and the web fetch tool call it without knowing that feature.
export interface SecretGuard {
  // The result with each stored secret that its text holds replaced by dots
  readonly redactResult: (result: JSONObject) => Promise<JSONObject>;

  // The reason a request to this URL is refused, or null: a URL that carries a stored secret to a
  // host outside the origins of the entry that holds it
  readonly readURLRefusal: (url: string) => Promise<string | null>;
}

export const noSecretGuard: SecretGuard = {
  redactResult: (result) => Promise.resolve(result),
  readURLRefusal: () => Promise.resolve(null),
};
