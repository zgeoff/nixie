import type { CREDENTIAL_STAND_IN } from '../constants.ts';
import type { ModelChoice, ModelUsage, PictureLimits, ProviderProfile } from '../types.ts';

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
}

export interface OfferedModel {
  readonly id: string;
  readonly name: string;
  readonly contextWindow: number;

  // the usual one first
  readonly efforts: readonly string[];

  // dollars for each million tokens, or null when nixie knows no price
  readonly prices: { readonly input: number; readonly output: number } | null;
  readonly pictures?: PictureLimits | null;
  readonly canLoadTools?: boolean;
  readonly canPinUpstream?: true;
}

// One place that runs models, as the models feature takes it.
export interface ModelSource<Connect> {
  readonly id: string;
  readonly name: string;
  readonly connect: Connect;
  readonly reaches: { readonly origin: string; readonly within?: string };
  readonly models: readonly OfferedModel[];
  readonly buildProfile: (choice: ModelChoice) => ProviderProfile;

  // Dollars, or null when no price is known.
  readonly findPrice: (model: string, usage: ModelUsage) => number | null;
}
