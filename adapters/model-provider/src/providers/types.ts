import type { FeatureNetwork } from '@heynixie/kernel';
import type { CREDENTIAL_STAND_IN } from '../constants.ts';
import type {
  ModelChoice,
  ModelPrices,
  ModelUsage,
  PictureLimits,
  ProviderProfile,
} from '../types.ts';

type CredentialHeader = 'authorization' | 'x-api-key';

// Where a credential goes, and how its request carries it: in the place of the stand-in that the
// guest sends.
export interface ProviderSites {
  readonly origins: readonly string[];
  readonly paths: readonly string[];
  readonly methods: readonly ['POST'];
  readonly placement: {
    readonly kind: 'stand-in';
    readonly header: CredentialHeader;
    readonly standIn: typeof CREDENTIAL_STAND_IN;
    readonly scheme?: 'bearer';
  };
}

export interface PastedKey {
  readonly kind: 'paste';
  readonly sites: ProviderSites;

  // What to paste and where to find it, in words for the user.
  readonly asks: string;

  // The provider's own word for what to paste, such as a token.
  readonly credentialName: string;
}

// A sign-in by a code that the user types on the provider's own page.
export interface CodeSignIn {
  readonly kind: 'code';

  // Where the model requests carry the access token.
  readonly sites: ProviderSites;

  // How secrets trades the kept refresh token for an access token.
  readonly renewal: {
    readonly tokenURL: string;
    readonly origins: readonly string[];
    readonly clientID: string;
    readonly format?: 'form' | 'json';
  };

  // The one place that start and check reach.
  readonly signInOrigin: string;
  readonly start: (network: FeatureNetwork, signal: AbortSignal) => Promise<AskedCode>;
  readonly check: (
    handle: string,
    network: FeatureNetwork,
    signal: AbortSignal,
  ) => Promise<CheckedSignIn>;
}

// off: the account takes no code.
type AskedCode =
  | {
      readonly kind: 'started';
      readonly address: string;
      readonly code: string;

      // Whoever holds it can finish the sign-in.
      readonly handle: string;
      readonly everyMs: number;
      readonly lastsMs: number;
    }
  | { readonly kind: 'off'; readonly reason: string };

export type CheckedSignIn =
  | { readonly kind: 'waiting' }
  | {
      readonly kind: 'accepted';
      readonly token: string;
      readonly account: string;
      readonly identity?: string;
    }
  | { readonly kind: 'refused'; readonly reason: string };

interface AddedRates {
  readonly input: number;
  readonly output: number;
  readonly cachedInput?: number;
  readonly cacheWrite?: number;
  readonly cacheWrite1h?: number;
}

// What the user typed of a model that the list lacks.
export interface AddedModel {
  readonly contextWindow: number;

  // Dollars for each million tokens. Left out, nixie knows no price.
  readonly prices?: AddedRates & {
    readonly longPrompt?: AddedRates & { readonly overTokens: number };
  };
}

export interface OfferedModel {
  readonly id: string;
  readonly name: string;
  readonly contextWindow: number;

  // the usual one first
  readonly efforts: readonly string[];

  // dollars for each million tokens, or null when nixie knows no price
  readonly prices: ModelPrices | null;
  readonly pictures?: PictureLimits | null;
}

// One place that runs models, as the models feature takes it.
export interface ModelSource<Connect> {
  readonly id: string;
  readonly name: string;
  readonly connect: Connect;
  readonly reaches: { readonly origin: string; readonly within?: string };
  readonly models: readonly OfferedModel[];

  // Whether a choice may name the one provider behind this one that answers.
  readonly canPinUpstream?: true;

  // Whether it bills a plan of the user's, which they sign in to.
  readonly isPlan?: true;

  // The day its prices were listed, as YYYY-MM-DD.
  readonly pricesFrom: string;
  readonly buildProfile: (choice: ModelChoice, added?: AddedModel) => ProviderProfile;

  // Dollars, or null when no price is known.
  readonly findPrice: (
    model: string,
    usage: ModelUsage,
    added?: Partial<AddedModel>,
  ) => number | null;
}
