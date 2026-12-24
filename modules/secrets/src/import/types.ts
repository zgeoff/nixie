import type { SignIn } from '../service/attach-use.ts';
import type { Sites } from '../types.ts';

interface EarlierSecret {
  // The feature and the type of its use that hold the secret from now on.
  readonly feature: string;
  readonly type: string;
  readonly label: string;

  // Of the record that it belongs to, for the mark that takes the value's place.
  readonly shortID?: string | null;
  readonly sites: Sites;
}

interface OpenSecret extends EarlierSecret {
  readonly value: string;
  readonly signIn?: SignIn;
  readonly sealed?: undefined;
}

export interface EarlierSealed {
  // The key that seals the value, by the ID that its holder gave it here.
  readonly keyID: string;

  // Under that key, as base64url: a 12-byte IV, then the AES-GCM ciphertext and tag.
  readonly value: string;

  // The ID that the earlier nixie bound the value to.
  readonly boundTo: string;
}

interface SealedSecret extends EarlierSecret {
  readonly sealed: EarlierSealed;
  readonly value?: undefined;
}

export type ImportedSecret = OpenSecret | SealedSecret;

export interface KeptImport {
  readonly kept: readonly ImportedSecret[];

  // Whose act the import is, and when.
  readonly actorID: string;
  readonly atMs: number;

  // The ID source of the distribution.
  readonly newID: () => string;
}
