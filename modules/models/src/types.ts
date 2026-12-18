import type { AnswerMessage, ModelUsage } from '@heynixie/agent';
import type { KeyedFetch, SecretOptions } from '@heynixie/secrets';
import type { SettingsTables } from '@heynixie/settings';
import type { z } from 'zod';
import type {
  modelsValuesSchema,
  storedProfileSchema,
  storedRolesSchema,
} from './settings/models-values-schema.ts';

export type ModelRole = 'conversation' | 'task';

// The part of a provider profile that the deployment's credential binding fixes, and that a stored
// profile can never change.
export interface RouteProfile {
  readonly api: string;
  readonly baseURL: string;
  readonly model: string;
  readonly credential: {
    readonly kind: string;
    readonly accountID?: string;
    readonly planType?: string;
  };
}

export type Parsed<Value> =
  | { readonly kind: 'valid'; readonly value: Value }
  | { readonly kind: 'invalid'; readonly issue: string };

export type AnswerSource = AnswerMessage['source'];

// One request's end as a thread meters it: what it used, what answered, and when it went out.
export interface PricedAnswer {
  readonly usage: ModelUsage;
  readonly source: AnswerSource;
  readonly startedAtMs: number;
}

export type AnswerPricer = (usage: ModelUsage, source: AnswerSource) => number | null;

// The model provider's own rules, which the distribution passes in, so this feature holds no copy
// of them and imports no adapter.
export interface ModelsOptions<Profile extends RouteProfile, Prices> {
  // the profile the deployment's NIXIE_MODEL_* settings give, whose route is the one credential
  // binding; null when the deployment sets none
  readonly bootstrap: { readonly profile: Profile; readonly contextWindow: number } | null;
  readonly parseProfile: (input: unknown) => Parsed<Profile>;
  readonly parsePrices: (input: unknown) => Parsed<Prices>;
  readonly makePricer: (profile: Profile, prices: Prices | null) => AnswerPricer | null;

  // Left out, nobody signs in to a plan.
  readonly plan?: PlanLogin;
}

// stored: the role's own choice. bootstrap: no choice was made, so the deployment's profile runs.
// fallback: the stored choice is damaged, so the deployment's profile runs unpriced, and issue says
// why until the owner chooses again.
type ProfileOrigin = 'stored' | 'bootstrap' | 'fallback';

export type RoleProfile<Profile> =
  | { readonly kind: 'none' }
  | { readonly kind: 'invalid'; readonly issue: string }
  | {
      readonly kind: 'set';
      readonly from: ProfileOrigin;
      readonly profileID: string | null;
      readonly profile: Profile;
      readonly contextWindow: number;
      readonly isPriced: boolean;
      readonly issue: string | null;

      // when the role's choice or its profile last changed; null when neither ever did
      readonly changedAtMs: number | null;
    };

// The profile a role runs on, with its prices and when what decides them last changed: the role's
// choice or the profile's own fields, whichever is later; null when neither ever changed.
export type EffectiveProfile<Profile, Prices> =
  | { readonly kind: 'none' }
  | { readonly kind: 'invalid'; readonly issue: string }
  | {
      readonly kind: 'set';
      readonly from: ProfileOrigin;
      readonly profileID: string | null;
      readonly profile: Profile;
      readonly contextWindow: number;
      readonly prices: Prices | null;
      readonly changedAtMs: number | null;
      readonly issue: string | null;
    };

// A stored profile holds only what the binding leaves free; prices stay in the operator's
// snake_case form, and both parse again on every read.
export type StoredProfile = z.infer<typeof storedProfileSchema>;

export type StoredRoles = z.infer<typeof storedRolesSchema>;

export type ModelsValues = z.infer<typeof modelsValuesSchema>;

export type ReadProfile<Profile, Prices> =
  | {
      readonly kind: 'valid';
      readonly profile: Profile;
      readonly contextWindow: number;
      readonly prices: Prices | null;
      readonly changedAtMs: number;
    }
  | { readonly kind: 'invalid'; readonly issue: string };

// A provider's plan that the user signs in to with a code, such as a ChatGPT plan. The distribution
// passes it in, so this feature knows no provider.
export interface PlanLogin extends Required<Pick<SecretOptions, 'sites' | 'signIn'>> {
  // Sends with a key, for requests on the plan.
  readonly fetch: KeyedFetch;

  // Asks the provider for a code. off: the account can't sign in this way, and reason says what to do.
  readonly start: (
    signal: AbortSignal,
  ) => Promise<StartedSignIn | { readonly kind: 'off'; readonly reason: string }>;

  // Asks once whether the user entered the code. It throws when the provider can't say.
  readonly check: (
    handle: string,
    signal: AbortSignal,
  ) => Promise<
    | { readonly kind: 'waiting' }
    | { readonly kind: 'accepted'; readonly token: string; readonly account: string }
    | { readonly kind: 'refused'; readonly reason: string }
  >;
}

export interface StartedSignIn {
  readonly kind: 'started';
  readonly address: string;
  readonly code: string;

  // What check needs. Whoever holds it can finish the sign-in, so it is sealed and shown nowhere.
  readonly handle: string;
  readonly everyMs: number;
  readonly lastsMs: number;
}

export interface SignInTables {
  // The last sign-in, until it is accepted. asked: the user pressed the button, and no code came yet.
  readonly models_sign_in: {
    state: 'asked' | 'waiting' | 'failed';
    subject_id: string;
    event_id: string;
    every_ms: number;
    expires_at_ms: number;
  };
}

export type ModelsTables = SettingsTables<'models', 'settings'> & SignInTables;

export interface ModelsScope {
  readonly name: 'models';
  readonly tables: ModelsTables;
  readonly subjects: 'models.settings' | 'models.login';
}
