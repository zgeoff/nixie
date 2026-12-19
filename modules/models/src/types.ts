import type { AnswerMessage, ModelUsage, SendOut } from '@heynixie/agent';
import type { SecretOptions } from '@heynixie/secrets';
import type { SettingsTables } from '@heynixie/settings';
import type { z } from 'zod';
import type { choiceSchema, modelsValuesSchema } from './settings/models-values-schema.ts';

export type ModelRole = 'conversation' | 'task';

export type AnswerSource = AnswerMessage['source'];

// One request's end as a thread meters it: what it used, what answered, and when it went out.
export interface PricedAnswer {
  readonly usage: ModelUsage;
  readonly source: AnswerSource;
  readonly startedAtMs: number;
}

// Somewhere a model runs, such as a Claude plan or OpenRouter. The distribution lists them, and this
// feature knows none. Each one is an adapter that holds its own address.
export interface Provider<Profile> {
  // Kept with the user's choice, so it never changes, such as claude-plan.
  readonly id: string;
  readonly name: string;
  readonly connect: PastedKey | CodeSignIn | { readonly kind: 'none' };
  readonly models: readonly OfferedModel[];
  readonly buildProfile: (model: string, effort: string) => Profile;

  // A request's price in dollars, or null when the model has none.
  readonly price: (model: string, usage: ModelUsage) => number | null;
}

// Where the credential may go, and how it is placed there. The provider's own address and no other.
type Sites = NonNullable<SecretOptions['sites']>;

interface PastedKey {
  readonly kind: 'paste';
  readonly sites: Sites;

  // What to paste and where to get it, for the page.
  readonly asks: string;
}

export interface CodeSignIn {
  readonly kind: 'code';
  readonly sites: Sites;
  readonly renewal: NonNullable<SecretOptions['signIn']>;

  // Asks the provider for a code. off: the account can't sign in this way, and reason says what to do.
  readonly start: (
    send: SendOut,
    signal: AbortSignal,
  ) => Promise<StartedSignIn | { readonly kind: 'off'; readonly reason: string }>;

  // Asks once whether the user entered the code. It throws when the provider can't say.
  readonly check: (
    handle: string,
    send: SendOut,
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

export interface OfferedModel {
  readonly id: string;
  readonly name: string;
  readonly contextWindow: number;

  // Those it takes, the usual one first.
  readonly efforts: readonly string[];

  // Dollars per million tokens, for the page. null: no price is known, so no dollar limit can run.
  readonly prices: { readonly input: number; readonly output: number } | null;
}

export type Choice = z.infer<typeof choiceSchema>;

// A model asked for outside the settings, such as for one task. Its usual effort when left out.
export interface AskedModel {
  readonly provider: string;
  readonly model: string;
  readonly effort?: string | undefined;
}

export type ModelsValues = z.infer<typeof modelsValuesSchema>;

// What the deployment sets nixie up with, until the user chooses.
export interface FirstModel {
  readonly choice: Choice;

  // Reads the key from where the deployment keeps it. A new key there is taken, also later.
  readonly readKey?: () => Promise<string>;
}

// waiting: no request can go out, and reason says why, in words for the user.
export type RoleModel<Profile> =
  | { readonly kind: 'waiting'; readonly reason: string }
  | {
      readonly kind: 'set';
      readonly choice: Choice;
      readonly profile: Profile;
      readonly contextWindow: number;
      readonly isPriced: boolean;
      readonly send: SendOut;

      // when the user last changed what this role runs on; null while they never did
      readonly changedAtMs: number | null;
    };

export interface ConnectTables {
  // Each provider's last sign-in, until it is accepted. asked: the user pressed the button, and no code
  // came yet.
  readonly models_sign_in: {
    provider: string;
    state: 'asked' | 'waiting' | 'failed';
    subject_id: string;
    event_id: string;
    every_ms: number;
    expires_at_ms: number;
  };

  // The digest of the deployment's key as it was last taken.
  readonly models_taken_key: { provider: string; digest: string };
}

export type ModelsTables = SettingsTables<'models', 'settings'> & ConnectTables;

export interface ModelsScope {
  readonly name: 'models';
  readonly tables: ModelsTables;
  readonly subjects: 'models.settings' | 'models.login';
}
