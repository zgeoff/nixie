import type { ChosenModel, ModelChoice, ModelUsage } from '@heynixie/agent';
import type { FeatureNetwork } from '@heynixie/kernel';
import type { DefaultSignIn, SecretHandle, Sites } from '@heynixie/secrets';
import type { SettingsTables } from '@heynixie/settings';
import type { z } from 'zod';
import type { CopyRow } from './copies/types.ts';
import type { addedModelSchema } from './settings/added-model-schema.ts';
import type { modelsValuesSchema } from './settings/models-values-schema.ts';

type ModelRole = 'conversation' | 'task' | 'small';

// Dollars for each million tokens. A cache rate left out counts as the input rate.
interface Rates {
  readonly input: number;
  readonly output: number;
  readonly cachedInput?: number;
  readonly cacheWrite?: number;

  // For what the provider keeps for an hour.
  readonly cacheWrite1h?: number;
}

export interface Prices extends Rates {
  // Past overTokens, the whole request takes these.
  readonly longPrompt?: Rates & { readonly overTokens: number };
}

export interface OfferedModel {
  // The provider's own ID for it.
  readonly id: string;
  readonly name: string;
  readonly contextWindow: number;

  // The usual one first.
  readonly efforts: readonly string[];

  // null: no price is known, so no dollar limit can hold on it.
  readonly prices: Prices | null;

  // The most pictures one request takes, and their bytes in all. Left out, the agent's own limits.
  // null: it sees none.
  readonly pictures?: { readonly count: number; readonly bytes: number } | null;
  readonly canLoadTools?: boolean;
}

// What the user typed of a model that a provider's list lacks, or has wrong.
export type AddedModel = z.infer<typeof addedModelSchema>;

export interface AddedEntry {
  readonly provider: string;
  readonly id: string;
  readonly model: AddedModel;
}

interface PastedKey {
  readonly kind: 'paste';
  readonly sites: Sites;

  // What to paste and where to find it, in words for the user.
  readonly asks: string;
}

// A sign-in by a code that the user types on the provider's own page.
export interface CodeSignIn {
  readonly kind: 'code';
  readonly sites: Sites;

  // How the kept token is traded for the one that a request carries.
  readonly renewal: DefaultSignIn;

  // The one place that start and check reach.
  readonly signInOrigin: string;

  // off: the account takes no code.
  readonly start: (
    network: FeatureNetwork,
    signal: AbortSignal,
  ) => Promise<StartedSignIn | { readonly kind: 'off'; readonly reason: string }>;

  // A throw says nothing about the sign-in, so nixie asks again.
  readonly check: (
    handle: string,
    network: FeatureNetwork,
    signal: AbortSignal,
  ) => Promise<
    | { readonly kind: 'waiting' }
    | { readonly kind: 'accepted'; readonly token: string; readonly account: string }
    | { readonly kind: 'refused'; readonly reason: string }
  >;
}

export interface StartedSignIn {
  readonly kind: 'started';

  // The page to open, on signInOrigin.
  readonly address: string;
  readonly code: string;

  // Whoever holds it can finish the sign-in.
  readonly handle: string;
  readonly everyMs: number;
  readonly lastsMs: number;
}

// A key that only the deployment holds, so there is nothing for the user to connect.
interface DeploymentKey extends KeySource {
  readonly kind: 'deployment';
  readonly sites: Sites;
}

// Where the deployment keeps a key.
export interface KeySource {
  readonly readKey: () => Promise<string>;

  // What the deployment calls the setting that names the key's file, for the user to look at.
  readonly keySetting?: string;

  // The last day the key works, as YYYY-MM-DD.
  readonly lastDay?: string;
}

// Somewhere a model runs, such as a Claude plan or OpenRouter. Each one is an adapter that holds
// its own address, and the distribution lists them.
export interface Provider<Profile> {
  // Kept with the user's choice, so it never changes. It is also the type of its secrets use.
  readonly id: string;
  readonly name: string;
  readonly connect: PastedKey | CodeSignIn | DeploymentKey | { readonly kind: 'none' };

  // Where its model requests go.
  readonly reaches: { readonly origin: string; readonly within?: string };

  // The list that nixie ships with.
  readonly models: readonly OfferedModel[];

  // Whether a choice may name the one provider behind this one that answers.
  readonly canPinUpstream?: true;

  // The day its prices were listed, as YYYY-MM-DD. Left out for prices that the user typed.
  readonly pricesFrom?: string;

  // added is the user's own entry for the model.
  readonly buildProfile: (choice: ModelChoice, added?: AddedModel) => Profile;

  // Dollars, or null when no price is known. The prices of added stand in for the list's.
  readonly findPrice: (model: string, usage: ModelUsage, added?: AddedModel) => number | null;
}

// What the deployment sets nixie up with, until the user chooses.
export interface FirstModel extends Partial<KeySource> {
  readonly choice: ModelChoice;
}

export interface TaskModel {
  readonly choice: ModelChoice;

  // When to pick it, for whoever starts a task.
  readonly about: string;

  // Starting a task on it asks the user.
  readonly asksFirst: boolean;
}

// null for the task role: whatever the conversation runs on. null for small: it is off.
export interface Choices {
  readonly conversation: ModelChoice | null;
  readonly task: ModelChoice | null;
  readonly small: ModelChoice | null;
  readonly taskModels: Readonly<Record<string, TaskModel>>;
}

// The most tokens a request of each may hold. null: the whole window of its model.
export interface ContextWindows {
  readonly conversation: number | null;
  readonly task: number | null;
}

// What a request is for: a role, or a task model by its name. null in place of the name is the task
// role.
export type AskedFor = { readonly role: ModelRole } | { readonly taskModel: string | null };

export type WaitReason =
  | 'none-chosen'
  | 'provider-gone'
  | 'model-gone'
  | 'not-connected'
  | 'sign-in-ended'
  | 'key-refused';

// No request can go out, and text says why, in words for the user.
export interface WaitingModel {
  readonly kind: 'waiting';
  readonly provider: string | null;
  readonly reason: WaitReason;
  readonly text: string;
}

export type ReadModel<Profile> = ChosenModel<Profile> | WaitingModel;

export type ProviderState = 'connected' | 'not-connected' | 'ended' | 'key-refused';

export type Credentials = Readonly<Record<string, SecretHandle>>;

// What every read of a choice needs of the start.
export interface ModelsDeps<Profile> {
  readonly providers: readonly Provider<Profile>[];
  readonly credentials: Credentials;
  readonly first: FirstModel | null;

  // How many days before a key's last one the user hears of it.
  readonly warnDays: number;
}

export type ModelsValues = z.infer<typeof modelsValuesSchema>;

export interface ProviderRow {
  provider: string;
  subject_id: string;

  // 1 from a connect until a disconnect.
  is_connected: number;

  // The place of the last connect in the log, or null before the first.
  connected_seq: number | null;

  // The action that connected it, or null when the deployment did.
  action_id: string | null;
  connected_by: 'you' | 'deployment' | null;
  last_day: string | null;

  // Where the deployment's key goes, or null for a key that the user pasted.
  origin: string | null;
  fingerprint: string | null;

  // When it refused the credential it has now.
  refused_at_ms: number | null;

  // When a request for this model found no credit left or the plan used up, and which of the two. null
  // once one for it succeeds.
  capped_at_ms: number | null;
  capped_model: string | null;
  capped_by: 'billing' | 'quota' | null;

  // Of the deployment's key file, as nixie last read it.
  taken_digest: string | null;

  // The last connect, whose event seals which account signed in.
  account_event_id: string | null;
  connected_at_ms: number | null;
}

// Each provider's last try to sign in with a code, until it is kept.
export interface SignInRow {
  provider: string;
  subject_id: string;

  // The action that asked.
  action_id: string;

  // asked: no code came yet.
  state: 'asked' | 'waiting' | 'failed';

  // The event that seals the code, or the reason.
  event_id: string;
  every_ms: number | null;
  ends_at_ms: number | null;
}

export type ModelsTables = SettingsTables<'models', 'settings'> & {
  readonly models_providers: ProviderRow;
  readonly models_sign_ins: SignInRow;
  readonly models_copies: CopyRow;
};

export interface ModelsScope {
  readonly name: 'models';
  readonly tables: ModelsTables;
  readonly subjects: 'models.settings' | 'models.provider' | 'models.sign-in' | 'models.copy';
}
