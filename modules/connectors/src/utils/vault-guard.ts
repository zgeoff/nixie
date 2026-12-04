import type { JSONObject } from '@heynixie/log/records';

// What keeps a vault secret out of a model's reach. The vault builds it, and the computer and the
// web fetch tool call it, so neither names the vault.
export interface VaultGuard {
  // The result with each vault secret that its text holds replaced by dots
  readonly redactResult: (result: JSONObject) => Promise<JSONObject>;

  // The reason a request to this URL is refused, or null: a URL that carries a vault secret to a
  // host outside the origins of the entry that holds it
  readonly readURLRefusal: (url: string) => Promise<string | null>;
}

export const noVaultGuard: VaultGuard = {
  redactResult: (result) => Promise.resolve(result),
  readURLRefusal: () => Promise.resolve(null),
};
